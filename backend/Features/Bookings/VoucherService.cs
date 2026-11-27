using HomestayAuth.Api.Domain.Entities;
using HomestayAuth.Api.Infrastructure.Persistence;
using Microsoft.EntityFrameworkCore;

namespace HomestayAuth.Api.Features.Bookings;

public sealed record VoucherQuote(long Id, string Code, string Name, decimal DiscountAmount, string FundedBy);
public sealed record VoucherOption(long Id, string Code, string Name, string? Description, string DiscountType,
    decimal DiscountValue, decimal? MaximumDiscount, decimal MinimumBookingAmount, DateTime ValidUntil,
    long? HomestayId, string? HomestayName, string FundedBy, decimal DiscountAmount,
    bool Eligible, bool WillApply, string? Reason);

public sealed class VoucherService(AppDbContext db)
{
    // A usage only consumes the voucher while its booking is alive or was lost through the guest's own
    // choice. Abandoned holds (Expired/PaymentFailed) and host cancellations give the use back, so a
    // limited voucher cannot be exhausted by creating unpaid holds.
    public IQueryable<VoucherUsage> CountedUsages(DateTime now) =>
        db.VoucherUsages.Where(u => db.Bookings.Any(b => b.Id == u.BookingId
            && (BookingRules.ReservedStatuses.Contains(b.Status)
                || b.Status == BookingStatus.CheckedOut
                || b.Status == BookingStatus.NoShow
                || (b.Status == BookingStatus.Hold && b.HoldExpiresAt > now)
                || (b.Status == BookingStatus.Cancelled && db.Cancellations.Any(c => c.BookingId == b.Id && c.CancelledBy == b.CustomerId)))));

    public async Task<IReadOnlyList<VoucherOption>> Options(long homestayId, long? customerId, decimal eligibleAmount,
        decimal promotionDiscount, bool allowWithDeal, DateTime now, CancellationToken cancellationToken = default)
    {
        var vouchers = await db.Vouchers.AsNoTracking()
            .Where(x => x.Status == "Active" && x.IsPublic && x.ValidFrom <= now && x.ValidUntil >= now
                && (!x.HomestayId.HasValue || x.HomestayId == homestayId))
            .OrderBy(x => x.ValidUntil).ThenBy(x => x.Id).Take(50)
            .Select(x => new { x.Id, x.Code, x.Name, x.Description, x.DiscountType, x.DiscountValue, x.MaximumDiscount,
                x.MinimumBookingAmount, x.ValidUntil, x.HomestayId, x.FundedBy, x.UsageLimit, x.UsageLimitPerCustomer,
                HomestayName = x.HomestayId == null ? null : db.Homestays.Where(h => h.Id == x.HomestayId).Select(h => h.Name).FirstOrDefault() })
            .ToListAsync(cancellationToken);
        if (vouchers.Count == 0) return [];

        var ids = vouchers.Select(x => x.Id).ToArray();
        var usageRows = await CountedUsages(now).Where(x => ids.Contains(x.VoucherId))
            .GroupBy(x => x.VoucherId)
            .Select(group => new {
                Id = group.Key,
                Count = group.Count(),
                CustomerCount = customerId.HasValue ? group.Count(x => x.CustomerId == customerId.Value) : 0
            }).ToListAsync(cancellationToken);
        var usageById = usageRows.ToDictionary(x => x.Id);

        return vouchers.Select(voucher =>
        {
            var usage = usageById.GetValueOrDefault(voucher.Id);
            string? reason = null;
            if (!allowWithDeal) reason = "Deal phút chót hiện tại không cho áp dụng thêm voucher.";
            else if (eligibleAmount < voucher.MinimumBookingAmount)
                reason = $"Cần booking từ {voucher.MinimumBookingAmount:N0}đ (còn thiếu {voucher.MinimumBookingAmount - eligibleAmount:N0}đ).";
            else if (voucher.UsageLimit.HasValue && (usage?.Count ?? 0) >= voucher.UsageLimit.Value)
                reason = "Voucher đã hết lượt sử dụng.";
            else if (customerId.HasValue && (usage?.CustomerCount ?? 0) >= voucher.UsageLimitPerCustomer)
                reason = "Bạn đã sử dụng hết số lượt của voucher này.";

            var discount = voucher.DiscountType == "Percentage"
                ? decimal.Round(eligibleAmount * voucher.DiscountValue / 100m, 0, MidpointRounding.AwayFromZero)
                : voucher.DiscountValue;
            if (voucher.MaximumDiscount.HasValue) discount = Math.Min(discount, voucher.MaximumDiscount.Value);
            discount = Math.Clamp(discount, 0, eligibleAmount);
            var eligible = reason is null;
            var willApply = eligible && (allowWithDeal || discount >= promotionDiscount);
            if (eligible && !willApply) reason = "Ưu đãi giá phòng hiện tại giảm nhiều hơn voucher này.";
            return new VoucherOption(voucher.Id, voucher.Code, voucher.Name, voucher.Description, voucher.DiscountType,
                voucher.DiscountValue, voucher.MaximumDiscount, voucher.MinimumBookingAmount, voucher.ValidUntil,
                voucher.HomestayId, voucher.HomestayName, voucher.FundedBy, discount, eligible, willApply, reason);
        }).ToArray();
    }

    public async Task<(VoucherQuote? Quote, string? Error)> Validate(string? code, long homestayId, long? customerId,
        decimal eligibleAmount, DateTime now, CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(code)) return (null, null);
        var normalized = code.Trim().ToUpperInvariant();
        var voucher = await db.Vouchers.AsNoTracking().SingleOrDefaultAsync(x => x.Code == normalized, cancellationToken);
        if (voucher is null) return (null, "Mã voucher không tồn tại.");
        if (voucher.Status != "Active") return (null, "Voucher đang tạm ngưng.");
        if (now < voucher.ValidFrom || now > voucher.ValidUntil) return (null, "Voucher chưa đến thời gian áp dụng hoặc đã hết hạn.");
        if (voucher.HomestayId.HasValue && voucher.HomestayId != homestayId) return (null, "Voucher không áp dụng cho homestay này.");
        if (eligibleAmount < voucher.MinimumBookingAmount) return (null, $"Đơn phòng phải đạt tối thiểu {voucher.MinimumBookingAmount:N0}đ.");
        if (await LimitError(voucher, customerId, now, null, cancellationToken) is { } limitError) return (null, limitError);
        var discount = voucher.DiscountType == "Percentage"
            ? decimal.Round(eligibleAmount * voucher.DiscountValue / 100m, 0, MidpointRounding.AwayFromZero)
            : voucher.DiscountValue;
        if (voucher.MaximumDiscount.HasValue) discount = Math.Min(discount, voucher.MaximumDiscount.Value);
        discount = Math.Clamp(discount, 0, eligibleAmount);
        return (new(voucher.Id, voucher.Code, voucher.Name, discount, voucher.FundedBy), null);
    }

    // Retrying payment revives a booking whose voucher use was released, so the limits must be re-checked
    // (another guest may have taken the last use meanwhile). Callers hold the voucher lock.
    public async Task<string?> RevalidateForRetry(long bookingId, long customerId, DateTime now, CancellationToken cancellationToken = default)
    {
        var usage = await db.VoucherUsages.AsNoTracking().SingleOrDefaultAsync(x => x.BookingId == bookingId, cancellationToken);
        if (usage is null) return null;
        var voucher = await db.Vouchers.AsNoTracking().SingleAsync(x => x.Id == usage.VoucherId, cancellationToken);
        var error = await LimitError(voucher, customerId, now, bookingId, cancellationToken);
        return error is null ? null : $"Voucher {usage.CodeUsed} đã hết lượt trong lúc chờ thanh toán. Vui lòng đặt lại để nhận giá mới.";
    }

    public async Task<long?> VoucherIdForBooking(long bookingId, CancellationToken cancellationToken = default) =>
        await db.VoucherUsages.Where(x => x.BookingId == bookingId).Select(x => (long?)x.VoucherId).SingleOrDefaultAsync(cancellationToken);

    private async Task<string?> LimitError(Voucher voucher, long? customerId, DateTime now, long? excludingBookingId, CancellationToken cancellationToken)
    {
        var usages = CountedUsages(now).Where(x => x.VoucherId == voucher.Id && (!excludingBookingId.HasValue || x.BookingId != excludingBookingId));
        if (voucher.UsageLimit.HasValue && await usages.CountAsync(cancellationToken) >= voucher.UsageLimit)
            return "Voucher đã hết lượt sử dụng.";
        if (customerId.HasValue && await usages.CountAsync(x => x.CustomerId == customerId, cancellationToken) >= voucher.UsageLimitPerCustomer)
            return "Bạn đã sử dụng hết số lượt của voucher này.";
        return null;
    }
}

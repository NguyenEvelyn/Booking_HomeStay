using System.ComponentModel.DataAnnotations;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using HomestayAuth.Api.Domain.Entities;
using HomestayAuth.Api.Features.Auth.DTOs;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace HomestayAuth.Api.Features.Auth.Services;

public partial class AuthService
{
    public async Task<string> CreateExternalGrantAsync(string provider, string subject, string? email,
        string? name, bool emailVerified, string challenge)
    {
        email = email?.Trim().ToLowerInvariant();
        if (email?.Length > 255 || !new EmailAddressAttribute().IsValid(email) || string.IsNullOrWhiteSpace(email))
            email = null;
        var fullName = string.IsNullOrWhiteSpace(name) ? email?.Split('@')[0] ?? "Khách Tripio" : name.Trim();
        if (fullName.Length > 100)
            fullName = fullName[..(char.IsHighSurrogate(fullName[99]) ? 99 : 100)];
        var code = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        var now = DateTime.UtcNow;
        await db.ExternalAuthGrants.Where(x => x.ExpiresAt <= now).ExecuteDeleteAsync();
        db.ExternalAuthGrants.Add(new ExternalAuthGrant
        {
            Hash = Digest(code),
            Challenge = challenge,
            Provider = provider,
            Subject = subject,
            Email = email,
            FullName = fullName,
            EmailVerified = email is not null && emailVerified,
            ExpiresAt = now.AddMinutes(2)
        });
        await db.SaveChangesAsync();
        return code;
    }

    public async Task<ExternalLoginResult> ExchangeExternalGrantAsync(ExternalExchangeRequest request)
    {
        try
        {
            return await RedeemGrantAsync(request);
        }
        catch (DbUpdateException error) when (error.InnerException is PostgresException
            { SqlState: PostgresErrorCodes.UniqueViolation })
        {
            return new(Message: "Tài khoản vừa được cập nhật. Vui lòng thử đăng nhập lại.", ErrorStatus: 409);
        }
    }

    private async Task<ExternalLoginResult> RedeemGrantAsync(ExternalExchangeRequest request)
    {
        var grantHash = Digest(request.Grant);
        await using var transaction = await db.Database.BeginTransactionAsync();
        // Serialize consumption and OTP attempts across concurrent requests and API instances.
        var grant = await db.ExternalAuthGrants
            .FromSqlInterpolated($"SELECT * FROM external_auth_grants WHERE grant_hash = {grantHash} FOR UPDATE")
            .SingleOrDefaultAsync();
        var now = DateTime.UtcNow;
        if (grant is null || grant.ExpiresAt <= now || !FixedEquals(grant.Challenge, Digest(request.Verifier)))
            return new(Message: "Phiên xác thực đã hết hiệu lực. Vui lòng đăng nhập lại.", ErrorStatus: 410);

        var identity = await db.ExternalIdentities.Include(x => x.User)
            .SingleOrDefaultAsync(x => x.Provider == grant.Provider && x.Subject == grant.Subject);
        var user = identity?.User;
        if (user is null)
        {
            if (grant.Email is null)
                return new(Message: "Nhà cung cấp chưa chia sẻ email. Hãy cấp quyền chia sẻ email hoặc dùng phương thức khác.", ErrorStatus: 422);

            user = await db.Users
                .FromSqlInterpolated($"SELECT * FROM users WHERE email = {grant.Email} FOR UPDATE")
                .SingleOrDefaultAsync();
            if (user?.Status == "Unverified")
                return new(Message: "Email này đã đăng ký trên Tripio. Hãy xác minh tài khoản Tripio trước khi liên kết.", ErrorStatus: 409);
            if (user is not null && user.Status != "Active")
                return LockedAccount();
            if (user is not null && await db.ExternalIdentities.AnyAsync(x => x.UserId == user.Id && x.Provider == grant.Provider))
                return new(Message: "Tài khoản Tripio đã liên kết với một tài khoản khác từ nhà cung cấp này.", ErrorStatus: 409);

            if (grant.OtpHash is not null || user is not null || !grant.EmailVerified)
            {
                if (grant.OtpHash is null)
                {
                    if (request.Otp is not null)
                        return new(Message: "Mã xác minh đã hết hiệu lực. Vui lòng đăng nhập lại.", ErrorStatus: 410);
                    if (!emailSender.IsConfigured)
                        return new(Message: "Dịch vụ gửi email chưa được cấu hình.", ErrorStatus: 503);
                    var otp = RandomNumberGenerator.GetInt32(0, 1_000_000).ToString("D6");
                    grant.OtpHash = HashVerificationCode($"{grant.Hash}:{otp}");
                    grant.LinkUserId = user?.Id;
                    grant.ExpiresAt = now.AddMinutes(10);
                    await db.SaveChangesAsync();
                    await transaction.CommitAsync();
                    try
                    {
                        await emailSender.SendNotificationAsync(grant.Email, user?.FullName ?? grant.FullName,
                            "Mã xác minh đăng nhập Tripio",
                            $"Nhập mã {otp} để tiếp tục đăng nhập Tripio bằng {grant.Provider}. Mã có hiệu lực trong 10 phút. Nếu bạn không yêu cầu, hãy bỏ qua email này.");
                    }
                    catch (Exception error) when (error is SmtpException or InvalidOperationException)
                    {
                        await db.ExternalAuthGrants.Where(x => x.Hash == grantHash).ExecuteDeleteAsync();
                        return new(Message: "Không gửi được mã xác minh. Vui lòng thử đăng nhập lại.", ErrorStatus: 503);
                    }
                    return new(RequiresVerification: true);
                }
                if (request.Otp is null)
                    return new(RequiresVerification: true);
                if (grant.LinkUserId != user?.Id)
                    return new(Message: "Tài khoản đã thay đổi. Vui lòng thử đăng nhập lại.", ErrorStatus: 409);
                if (!FixedEquals(grant.OtpHash, HashVerificationCode($"{grant.Hash}:{request.Otp}")))
                {
                    grant.OtpAttempts++;
                    var exhausted = grant.OtpAttempts >= 5;
                    if (exhausted) db.ExternalAuthGrants.Remove(grant);
                    await db.SaveChangesAsync();
                    await transaction.CommitAsync();
                    return exhausted
                        ? new(Message: "Bạn đã nhập sai quá nhiều lần. Vui lòng đăng nhập lại.", ErrorStatus: 410)
                        : new(Message: "Mã OTP không đúng.", ErrorStatus: 400);
                }
            }

            user ??= new User
            {
                FullName = grant.FullName,
                Email = grant.Email,
                Role = "Customer",
                Status = "Active",
                CreatedAt = now,
                UpdatedAt = now
            };
            user.EmailVerifiedAt ??= now;
            db.ExternalIdentities.Add(new ExternalIdentity
            {
                Provider = grant.Provider,
                Subject = grant.Subject,
                User = user
            });
        }

        if (user.Status != "Active") return LockedAccount();
        db.ExternalAuthGrants.Remove(grant);
        await db.SaveChangesAsync();
        var token = CreateToken(user);
        await transaction.CommitAsync();
        return new(User: ToResponse(user), AccessToken: token);
    }

    private static ExternalLoginResult LockedAccount() =>
        new(Message: "Tài khoản đã bị khóa. Vui lòng liên hệ hỗ trợ.", ErrorStatus: 403);

    private static string Digest(string value) =>
        WebEncoders.Base64UrlEncode(SHA256.HashData(Encoding.ASCII.GetBytes(value)));

    private static bool FixedEquals(string left, string right) =>
        CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(left), Encoding.ASCII.GetBytes(right));
}

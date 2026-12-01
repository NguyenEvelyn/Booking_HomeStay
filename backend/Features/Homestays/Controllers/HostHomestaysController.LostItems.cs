using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace HomestayAuth.Api.Features.Homestays.Controllers;

public sealed record LostItemStatusInput(string Status);
public sealed record LostItemRow(long Id, string RoomNumber, string Description, string StorageLocation,
    long RecordedBy, DateTime CreatedAt, string Status, bool HasPhoto);
public sealed record LostItemPhoto(byte[] Photo, string ContentType);

public sealed partial class HostHomestaysController
{
    [HttpGet("{id:long}/lost-items")]
    public async Task<IActionResult> GetLostItems(long id)
    {
        var items = await db.Database.SqlQuery<LostItemRow>($"""
            SELECT i.item_id AS "Id", i.room_number AS "RoomNumber", i.description AS "Description",
                   i.storage_location AS "StorageLocation", i.recorded_by AS "RecordedBy",
                   i.created_at AS "CreatedAt", i.status AS "Status", (i.photo IS NOT NULL) AS "HasPhoto"
            FROM room_lost_items i JOIN homestays h ON h.homestay_id = i.homestay_id
            WHERE i.homestay_id = {id} AND h.host_id = {HostId}
            ORDER BY i.item_id DESC
            """).ToListAsync();
        return Ok(items);
    }

    [HttpGet("{id:long}/lost-items/{itemId:long}/photo")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> GetLostItemPhoto(long id, long itemId)
    {
        var photo = await db.Database.SqlQuery<LostItemPhoto>($"""
            SELECT i.photo AS "Photo", i.photo_type AS "ContentType"
            FROM room_lost_items i JOIN homestays h ON h.homestay_id = i.homestay_id
            WHERE i.homestay_id = {id} AND i.item_id = {itemId} AND h.host_id = {HostId} AND i.photo IS NOT NULL
            """).SingleOrDefaultAsync();
        return photo is null ? NotFound() : Ok(new { base64 = Convert.ToBase64String(photo.Photo), photo.ContentType });
    }

    [HttpPatch("{id:long}/lost-items/{itemId:long}")]
    public async Task<IActionResult> UpdateLostItemStatus(long id, long itemId, LostItemStatusInput input)
    {
        if (input.Status is not ("Contacted" or "Returned"))
            return BadRequest(new { message = "Trạng thái đồ bỏ quên không hợp lệ." });

        var next = input.Status;
        var updated = await db.Database.ExecuteSqlInterpolatedAsync($"""
            UPDATE room_lost_items i SET status = {next}
            FROM homestays h
            WHERE h.homestay_id = i.homestay_id AND h.host_id = {HostId}
              AND i.homestay_id = {id} AND i.item_id = {itemId}
              AND (i.status = 'Held' OR (i.status = 'Contacted' AND {next} = 'Returned'))
            """);
        if (updated == 0) return Conflict(new { message = "Không thể cập nhật món đồ ở trạng thái hiện tại." });
        return Ok(new { status = next });
    }
}

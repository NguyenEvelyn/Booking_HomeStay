namespace HomestayAuth.Api.Domain.Entities;

public sealed class ExternalIdentity
{
    public required string Provider { get; set; }
    public required string Subject { get; set; }
    public required User User { get; set; }
    public long UserId { get; set; }
}

public sealed class ExternalAuthGrant
{
    public required string Hash { get; set; }
    public required string Challenge { get; set; }
    public required string Provider { get; set; }
    public required string Subject { get; set; }
    public string? Email { get; set; }
    public required string FullName { get; set; }
    public bool EmailVerified { get; set; }
    public DateTime ExpiresAt { get; set; }
    public string? OtpHash { get; set; }
    public int OtpAttempts { get; set; }
    public long? LinkUserId { get; set; }
}

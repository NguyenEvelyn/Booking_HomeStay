using System.ComponentModel.DataAnnotations;

namespace HomestayAuth.Api.Features.Auth.DTOs;

public sealed record ExternalExchangeRequest(
    [Required, RegularExpression("^[A-Za-z0-9_-]{43}$")] string Grant,
    [Required, RegularExpression("^[A-Za-z0-9_-]{43}$")] string Verifier,
    [RegularExpression("^[0-9]{6}$")] string? Otp);

public sealed record ExternalLoginResult(
    UserResponse? User = null, string? AccessToken = null, bool RequiresVerification = false,
    string? Message = null, int ErrorStatus = 0);

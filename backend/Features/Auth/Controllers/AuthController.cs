using System.Security.Claims;
using System.Text.RegularExpressions;
using HomestayAuth.Api.Features.Auth.DTOs;
using HomestayAuth.Api.Features.Auth.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace HomestayAuth.Api.Features.Auth.Controllers;

[ApiController]
[Route("api/auth")]
public class AuthController(IAuthService authService, IWebHostEnvironment environment, IAuthenticationSchemeProvider schemes) : ControllerBase
{
    [HttpPost("register")]
    [EnableRateLimiting("auth-register")]
    public async Task<IActionResult> Register(RegisterRequest request)
    {
        (UserResponse? User, string? VerificationCode) result;
        try { result = await authService.RegisterAsync(request); }
        catch (ArgumentException error) { return BadRequest(new { message = error.Message }); }
        catch (InvalidOperationException error) { return StatusCode(503, new { message = error.Message }); }
        return result.User is null
            ? Conflict(new { message = "Email hoặc số điện thoại đã được sử dụng." })
            : StatusCode(201, new
            {
                message = "Đăng ký thành công. Vui lòng nhập mã OTP đã gửi đến email.",
                user = result.User,
                requiresVerification = true
            });
    }

    [HttpPost("login")]
    [EnableRateLimiting("auth-login")]
    public async Task<IActionResult> Login(LoginRequest request)
    {
        var result = await authService.LoginAsync(request);
        if (result.User is null) return Unauthorized(new { message = result.Error });
        Response.Cookies.Append("token", result.Token!, CookieOptions(request.Remember));
        return Ok(new { message = "Đăng nhập thành công.", user = result.User, accessToken = result.Token });
    }

    [HttpPost("verify-email")]
    [EnableRateLimiting("auth-otp")]
    public async Task<IActionResult> VerifyEmail(VerifyEmailRequest request) =>
        await authService.VerifyEmailAsync(request)
            ? Ok(new { message = "Xác minh email thành công. Bạn có thể đăng nhập." })
            : BadRequest(new { message = "Mã OTP không đúng hoặc đã hết hạn." });

    [HttpPost("resend-verification")]
    [EnableRateLimiting("auth-login")]
    public async Task<IActionResult> ResendVerification(ResendVerificationRequest request)
    {
        (string? Code, string? Error) result;
        try { result = await authService.ResendVerificationAsync(request.Email); }
        catch (InvalidOperationException error) { return StatusCode(503, new { message = error.Message }); }
        return result.Code is null
            ? BadRequest(new { message = result.Error })
            : Ok(new { message = "Đã gửi lại mã OTP xác minh." });
    }

    [HttpPost("forgot-password")]
    [EnableRateLimiting("auth-register")]
    public async Task<IActionResult> ForgotPassword(ForgotPasswordRequest request)
    {
        try { await authService.RequestPasswordResetAsync(request.Email); }
        catch (InvalidOperationException error) { return StatusCode(503, new { message = error.Message }); }
        return Ok(new
        {
            message = "Nếu email đã đăng ký, mã OTP đặt lại mật khẩu đã được gửi."
        });
    }

    [HttpPost("reset-password")]
    [EnableRateLimiting("auth-otp")]
    public async Task<IActionResult> ResetPassword(ResetPasswordRequest request)
    {
        var result = await authService.ResetPasswordAsync(request);
        return result.Success
            ? Ok(new { message = "Đặt lại mật khẩu thành công. Bạn có thể đăng nhập bằng mật khẩu mới." })
            : BadRequest(new { message = result.Error });
    }

    [HttpPost("change-password")]
    [Authorize]
    [EnableRateLimiting("auth-login")]
    public async Task<IActionResult> ChangePassword(ChangePasswordRequest request)
    {
        var userId = long.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var result = await authService.ChangePasswordAsync(userId, request);
        if (!result.Success) return BadRequest(new { message = result.Error });
        Response.Cookies.Delete("token", CookieOptions());
        return Ok(new { message = "Đổi mật khẩu thành công. Vui lòng đăng nhập lại." });
    }

    [HttpGet("me")]
    [Authorize]
    public async Task<IActionResult> Me()
    {
        var userId = long.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        var user = await authService.GetUserAsync(userId);
        return user is null ? NotFound(new { message = "Người dùng không tồn tại." }) : Ok(new { user });
    }

    [HttpPost("logout")]
    [Authorize]
    public async Task<IActionResult> Logout()
    {
        var userId = long.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
        await authService.RevokeSessionsAsync(userId);
        Response.Cookies.Delete("token", CookieOptions());
        return Ok(new { message = "Đăng xuất thành công." });
    }

    [HttpGet("external/{provider}")]
    [EnableRateLimiting("auth-login")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> ExternalLogin(string provider, string? origin, string? challenge)
    {
        provider = provider.Equals("google", StringComparison.OrdinalIgnoreCase) ? "Google"
            : provider.Equals("facebook", StringComparison.OrdinalIgnoreCase) ? "Facebook" : "";
        if (string.IsNullOrEmpty(provider)) return BadRequest(new { message = "Nhà cung cấp không hợp lệ." });
        var clientOrigin = ExternalAuthRedirect.ResolveOrigin(origin);
        if (clientOrigin is null || challenge is null || !Regex.IsMatch(challenge, @"\A[A-Za-z0-9_-]{43}\z"))
            return BadRequest(new { message = "Địa chỉ website hoặc yêu cầu đăng nhập không hợp lệ." });
        var properties = new AuthenticationProperties { RedirectUri = Url.Action(nameof(ExternalCallback)) };
        properties.SetString(ExternalAuthRedirect.OriginKey, clientOrigin);
        properties.SetString(ExternalAuthRedirect.ChallengeKey, challenge);
        properties.SetString(ExternalAuthRedirect.ProviderKey, provider);
        if (await schemes.GetSchemeAsync(provider) is null)
            return Redirect(ExternalAuthRedirect.Destination(properties, "unavailable"));
        return Challenge(properties, provider);
    }

    [HttpGet("external/callback")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> ExternalCallback()
    {
        var result = await HttpContext.AuthenticateAsync("External");
        await HttpContext.SignOutAsync("External");
        var provider = result.Properties?.GetString(ExternalAuthRedirect.ProviderKey);
        var challenge = result.Properties?.GetString(ExternalAuthRedirect.ChallengeKey);
        var subject = result.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
        if (!result.Succeeded || provider is not ("Google" or "Facebook") ||
            string.IsNullOrWhiteSpace(challenge) || string.IsNullOrWhiteSpace(subject) || subject.Length > 255)
            return Redirect(ExternalAuthRedirect.Destination(result.Properties, "error"));

        var principal = result.Principal!;
        var emailVerified = provider == "Google" &&
            bool.TryParse(principal.FindFirstValue(ExternalAuthRedirect.GoogleEmailVerifiedClaim), out var verified) &&
            verified;
        var grant = await authService.CreateExternalGrantAsync(provider, subject,
            principal.FindFirstValue(ClaimTypes.Email), principal.FindFirstValue(ClaimTypes.Name), emailVerified, challenge);
        return Redirect(ExternalAuthRedirect.Destination(result.Properties, "exchange", grant));
    }

    [HttpPost("external/exchange")]
    [EnableRateLimiting("auth-otp")]
    [ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
    public async Task<IActionResult> ExternalExchange(ExternalExchangeRequest request)
    {
        var result = await authService.ExchangeExternalGrantAsync(request);
        if (result.ErrorStatus != 0)
            return StatusCode(result.ErrorStatus, new { message = result.Message });
        if (result.RequiresVerification)
            return Accepted(new { requiresVerification = true });
        Response.Cookies.Append("token", result.AccessToken!, CookieOptions());
        return Ok(new { user = result.User, accessToken = result.AccessToken });
    }

    private CookieOptions CookieOptions(bool remember = false)
        => new()
    {
        HttpOnly = true,
        Secure = environment.IsProduction(),
        SameSite = environment.IsProduction() ? SameSiteMode.None : SameSiteMode.Lax,
        Expires = remember
            ? DateTimeOffset.UtcNow.AddHours(int.TryParse(Environment.GetEnvironmentVariable("JWT_REMEMBER_HOURS"), out var hours) ? hours : 720)
            : null
    };
}

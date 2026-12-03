using System.Net;
using System.Net.Mail;
using System.Net.Http.Json;
using System.Net.Http.Headers;

namespace HomestayAuth.Api.Features.Auth.Services;

public interface IEmailOtpSender
{
    bool IsConfigured { get; }
    Task SendAsync(string email, string fullName, string code);
    Task SendPasswordResetAsync(string email, string fullName, string code);
    // Plain-text transactional notice (booking reminders, no-show notices). No-op when SMTP is not configured.
    Task SendNotificationAsync(string email, string fullName, string subject, string body);
}

public sealed class EmailOtpSender(IHttpClientFactory httpClientFactory) : IEmailOtpSender
{
    private readonly string? resendApiKey = Environment.GetEnvironmentVariable("RESEND_API_KEY")?.Trim();
    private readonly string? resendFrom = Environment.GetEnvironmentVariable("RESEND_FROM_EMAIL")?.Trim();
    private readonly string? brevoApiKey = Environment.GetEnvironmentVariable("BREVO_API_KEY")?.Trim();
    private readonly string? brevoFrom = Environment.GetEnvironmentVariable("BREVO_FROM_EMAIL")?.Trim();
    private readonly string? host = Environment.GetEnvironmentVariable("SMTP_HOST");
    private readonly string? username = Environment.GetEnvironmentVariable("SMTP_USERNAME");
    private readonly string? password = Environment.GetEnvironmentVariable("SMTP_PASSWORD")?.Replace(" ", "");
    private readonly string? configuredFrom = Environment.GetEnvironmentVariable("SMTP_FROM");
    private readonly int port = int.TryParse(Environment.GetEnvironmentVariable("SMTP_PORT"), out var value) ? value : 587;

    public bool IsConfigured => !string.IsNullOrWhiteSpace(resendApiKey)
        ? MailAddress.TryCreate(resendFrom, out _)
        : !string.IsNullOrWhiteSpace(brevoApiKey)
        ? MailAddress.TryCreate(brevoFrom, out _)
        : !string.IsNullOrWhiteSpace(host) && !string.IsNullOrWhiteSpace(username) && !string.IsNullOrWhiteSpace(password);

    public Task SendAsync(string email, string fullName, string code) => Send(email,
        "Mã xác minh tài khoản Tripio",
        $"Xin chào {fullName},\n\nMã OTP xác minh tài khoản Tripio của bạn là: {code}\nMã có hiệu lực trong 10 phút.\n\nKhông chia sẻ mã này với bất kỳ ai.");

    public Task SendPasswordResetAsync(string email, string fullName, string code) => Send(email,
        "Mã đặt lại mật khẩu Tripio",
        $"Xin chào {fullName},\n\nMã OTP đặt lại mật khẩu Tripio của bạn là: {code}\nMã có hiệu lực trong 10 phút.\n\nNếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.");

    public Task SendNotificationAsync(string email, string fullName, string subject, string body) =>
        Send(email, subject, $"Xin chào {fullName},\n\n{body}\n\nTrân trọng,\nTripio");

    private async Task Send(string email, string subject, string body)
    {
        if (!IsConfigured) return;
        if (!string.IsNullOrWhiteSpace(resendApiKey))
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.resend.com/emails");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", resendApiKey);
            request.Content = JsonContent.Create(new
            {
                from = $"Tripio <{new MailAddress(resendFrom!).Address}>",
                to = new[] { email },
                subject,
                text = body
            });
            await SendViaHttp(request, "Resend");
            return;
        }
        if (!string.IsNullOrWhiteSpace(brevoApiKey))
        {
            await SendViaBrevo(email, subject, body);
            return;
        }
        var from = host!.Equals("smtp.gmail.com", StringComparison.OrdinalIgnoreCase)
            ? username!
            : string.IsNullOrWhiteSpace(configuredFrom) ? username! : configuredFrom;
        using var client = new SmtpClient(host!, port)
        {
            EnableSsl = true,
            Credentials = new NetworkCredential(username, password)
        };
        using var message = new MailMessage(from, email) { Subject = subject, Body = body };
        await client.SendMailAsync(message);
    }

    private async Task SendViaBrevo(string email, string subject, string body)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "https://api.brevo.com/v3/smtp/email");
        request.Headers.Add("api-key", brevoApiKey);
        request.Content = JsonContent.Create(new
        {
            sender = new { email = new MailAddress(brevoFrom!).Address, name = "Tripio" },
            to = new[] { new { email } },
            subject,
            textContent = body
        });
        await SendViaHttp(request, "Brevo");
    }

    private async Task SendViaHttp(HttpRequestMessage request, string provider)
    {
        using var client = httpClientFactory.CreateClient("TransactionalEmail");
        try
        {
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead);
            if (!response.IsSuccessStatusCode)
                throw new SmtpException($"{provider} từ chối gửi email (HTTP {(int)response.StatusCode}).");
        }
        catch (Exception error) when (error is HttpRequestException or OperationCanceledException)
        {
            throw new SmtpException($"Không kết nối được dịch vụ gửi email {provider}.", error);
        }
    }
}

using Microsoft.AspNetCore.Authentication;

namespace HomestayAuth.Api.Features.Auth;

internal static class ExternalAuthRedirect
{
    public const string OriginKey = "tripio_origin";
    public const string ChallengeKey = "tripio_challenge";
    public const string ProviderKey = "tripio_provider";
    public const string GoogleEmailVerifiedClaim = "tripio_google_email_verified";

    private static string DefaultOrigin =>
        WebOrigin(Environment.GetEnvironmentVariable("CLIENT_URL") ?? "http://localhost:5173")
        ?? throw new InvalidOperationException("CLIENT_URL phải là origin HTTPS hoặc localhost.");

    public static string? ResolveOrigin(string? origin)
    {
        if (origin is null) return DefaultOrigin;
        var requested = WebOrigin(origin);
        if (requested is null) return null;
        if (requested == DefaultOrigin) return requested;
        var additional = (Environment.GetEnvironmentVariable("CLIENT_URLS") ?? "")
            .Split([',', ';'], StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        return additional.Select(WebOrigin).Contains(requested) ? requested : null;
    }

    public static string Destination(AuthenticationProperties? properties, string status, string? grant = null) =>
        $"{properties?.GetString(OriginKey) ?? DefaultOrigin}/#tripio-oauth?status={status}" +
        (grant is null ? "" : $"&grant={grant}");

    public static Task RemoteFailure(RemoteFailureContext context)
    {
        context.HandleResponse();
        context.Response.Headers.CacheControl = "no-store";
        context.Response.Redirect(Destination(context.Properties, "error"));
        return Task.CompletedTask;
    }

    private static string? WebOrigin(string origin)
    {
        if (!Uri.TryCreate(origin.Trim(), UriKind.Absolute, out var uri) ||
            (uri.Scheme != "https" && !(uri.Scheme == "http" && uri.IsLoopback)) ||
            uri.UserInfo.Length > 0 || uri.AbsolutePath != "/" || uri.Query.Length > 0 || uri.Fragment.Length > 0)
            return null;
        return uri.GetLeftPart(UriPartial.Authority);
    }
}

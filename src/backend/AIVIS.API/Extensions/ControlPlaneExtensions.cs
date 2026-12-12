using AIVIS.API.Auth;

namespace AIVIS.API.Extensions;

public static class ControlPlaneExtensions
{
    /// <summary>Session login (APP_PASSWORD) for the control-plane endpoints. Agent client is registered by Infrastructure.</summary>
    public static IServiceCollection AddSessionAuth(this IServiceCollection services)
    {
        services.AddSingleton(TimeProvider.System);
        services.AddSingleton<ISessionStore, InMemorySessionStore>();
        services.AddSingleton<LoginGuard>();
        return services;
    }
}

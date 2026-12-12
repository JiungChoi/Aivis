namespace AIVIS.Infrastructure.Configuration.Agent;

/// <summary>
/// Host control-plane daemon (Aivis-Agentd). Env: AGENT__BASEURL, AGENT__TOKEN.
/// </summary>
public class AgentConfig
{
    public const string Section = "Agent";
    public string BaseUrl { get; init; } = "http://host.docker.internal:8150";
    public string Token { get; init; } = "";
}

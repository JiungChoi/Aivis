using System.Text.Json.Serialization;
using AIVIS.API.Extensions;
using AIVIS.API.Routers;
using AIVIS.Application.BackgroundServices;
using AIVIS.Application.Extensions;
using AIVIS.Domain.Services;
using AIVIS.Infrastructure.DatabaseAccess;
using AIVIS.Infrastructure.Extensions;
using Microsoft.Extensions.DependencyInjection;

var builder = WebApplication.CreateBuilder(args);

builder.Configuration.AddEnvFile("../AIVIS.Infrastructure/Environments/Phase1/.env");

var port = builder.Configuration["App:Port"] ?? "5050";
// BIND_ADDRESS: loopback by default for a native run; the container sets 0.0.0.0 (docker port mapping
// needs it) and the host-side exposure is controlled by the compose port mapping instead.
var bindAddress = builder.Configuration["BIND_ADDRESS"] is { Length: > 0 } b ? b : "127.0.0.1";
builder.WebHost.UseUrls($"http://{bindAddress}:{port}");

builder.Services.AddCors(options => options.AddDefaultPolicy(policy =>
    policy.SetIsOriginAllowed(origin => new Uri(origin).Host == "localhost")
          .AllowAnyHeader()
          .AllowAnyMethod()
          .AllowCredentials()));   // session cookie for /api/auth + /api/services

builder.Services.AddOpenApi();

// Minimal API JSON: serialize enums as strings (프론트가 role/status/category 등을 문자열로 기대)
builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));

builder.Services.AddApplicationServices();
builder.Services.AddInfrastructureServices(builder.Configuration);
builder.Services.AddHostedService<MemoryConsolidationService>();
builder.Services.AddSessionAuth();

var app = builder.Build();

await app.SeedAsync();

// Ensure the local ~/AIVIS workspace folders exist (idempotent).
await app.Services.GetRequiredService<IWorkspaceService>().InitializeWorkspaceFoldersAsync();

if (app.Environment.IsDevelopment())
    app.MapOpenApi();

app.UseCors();
app.MapConversationRoutes();
app.MapUserRoutes();
app.MapVoiceRoutes();
app.MapScheduleRoutes();
app.MapNewsRoutes();
app.MapMemoryRoutes();
app.MapNoteRoutes();
app.MapTodoRoutes();
app.MapObsidianRoutes();
app.MapSuggestionsRoutes();
app.MapKnowledgeRoutes();
app.MapAuthRoutes();
app.MapServicesRoutes();
app.MapGet("/health", () => Results.Ok(new { status = "ok", timestamp = DateTime.UtcNow }));

app.Run();

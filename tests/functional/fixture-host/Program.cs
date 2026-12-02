using Allport_s_League_Scrambler;
using Allport_s_League_Scrambler.Data;
using Allport_s_League_Scrambler.Pickup;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.SpaServices.StaticFiles;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;

var run = Environment.GetEnvironmentVariable("LS_PW_RUN");
if (!Guid.TryParseExact(run, "N", out _) || !PickupEnvironment.DisposableTest ||
    Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") != "Development" ||
    Environment.GetEnvironmentVariable("ASPNETCORE_URLS") != "https://localhost:5003")
    throw new InvalidOperationException("A run-owned loopback Development host is required.");

var root = Path.Combine(Path.GetTempPath(), "LeagueHubPW-" + run);
using var host = Allport_s_League_Scrambler.Program.CreateHostBuilder(Array.Empty<string>())
    .ConfigureServices(services =>
    {
        services.AddControllers().AddApplicationPart(typeof(Startup).Assembly);
        services.Configure<SpaStaticFilesOptions>(options => options.RootPath = "ClientApp/dist-playwright/browser");
        services.AddDataProtection().SetApplicationName("LeagueHubPW-" + run)
            .PersistKeysToFileSystem(Directory.CreateDirectory(Path.Combine(root, "keys")));
    }).Build();

// Startup has completed its normal disposable configuration. Pin the connection before any request
// or initializer can create a DataContext. Never accept a caller-provided connection string.
var connection = new SqlConnectionStringBuilder {
    DataSource = @"(localdb)\LH" + run, InitialCatalog = "LeagueScramblerPickupTest",
    IntegratedSecurity = true, TrustServerCertificate = true, ApplicationName = "Playwright-" + run
};
Environment.SetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION", connection.ConnectionString);
Environment.SetEnvironmentVariable("SMTP_PICKUP_DIRECTORY", Directory.CreateDirectory(Path.Combine(root, "mail")).FullName);
using (var db = new DataContext())
{
    db.Database.OpenConnection();
    using var command = db.Database.GetDbConnection().CreateCommand();
    command.CommandText = "SELECT CONVERT(varchar(32),value) FROM sys.extended_properties WHERE class=0 AND name='PlaywrightRun' AND DB_NAME()='LeagueScramblerPickupTest' AND SERVERPROPERTY('IsLocalDB')=1";
    if (!Equals(command.ExecuteScalar(), run)) throw new InvalidOperationException("Run database identity mismatch.");
}
if (args.SequenceEqual(new[] { "--initialize-pickup" })) PickupEnvironment.Initialize();
else host.Run();

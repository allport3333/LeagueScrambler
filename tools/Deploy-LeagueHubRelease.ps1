[CmdletBinding()]
param([Parameter(Mandatory)][string] $ReleaseRoot)

$ErrorActionPreference = 'Stop'
$owner = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (!$owner.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Open Windows PowerShell as Administrator and run this script again.'
}

$root = (Resolve-Path -LiteralPath $ReleaseRoot).Path
$source = Join-Path $root 'app'
$destination = (Resolve-Path -LiteralPath 'C:\inetpub\wwwroot\NewLeagueScrambler').Path
$pool = 'LeagueScrambler'
$domain = 'www.allportsleaguehub.com'
$assembly = 'ASP.NET Core 2.2 with Angular 7.dll'
$commit = (Get-Content -LiteralPath (Join-Path $root 'commit.txt') -Raw).Trim()
if ($commit -notmatch '^[0-9a-f]{40}$' -or !(Test-Path -LiteralPath (Join-Path $source $assembly))) {
    throw 'The verified release manifest or application assembly is missing.'
}
if ($root.StartsWith($destination, [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The release package must be outside the live site directory.'
}
Import-Module WebAdministration
$sites = @(Get-Website | Where-Object {
    [Environment]::ExpandEnvironmentVariables($_.physicalPath).TrimEnd('\') -ieq $destination
})
if ($sites.Count -ne 1) { throw 'Could not identify exactly one IIS site at the expected physical path.' }
$site = $sites[0]
$sitePool = (Get-Item -LiteralPath ('IIS:\Sites\' + $site.Name)).applicationPool
$binding = @(Get-WebBinding -Name $site.Name | Where-Object { $_.protocol -in @("http","https") -and $_.bindingInformation -like "*:$domain" })
$appcmd = Join-Path $env:windir 'System32\inetsrv\appcmd.exe'
$applications = @(& $appcmd list app "/apppool.name:$pool" '/text:APP.NAME')
if ($sitePool -ne $pool -or !$binding.Count -or $applications.Count -ne 1 -or $applications[0].Trim() -ne ($site.Name+'/')) {
    throw 'The IIS binding or application pool differs from the expected production configuration.'
}
if ((Get-WebAppPoolState -Name $pool).Value -ne 'Started') { throw 'Production application pool is not started.' }
$siteUrl = "https://$domain/"
if ((Invoke-WebRequest -UseBasicParsing -Uri $siteUrl -TimeoutSec 30).StatusCode -ne 200) {
    throw 'The current live site failed its pre-deployment health check.'
}
$index = Get-Content -LiteralPath (Join-Path $source 'ClientApp\dist\browser\index.html') -Raw
$bundle = [regex]::Match($index,'main-[\w-]+\.js').Value
if (!$bundle) { throw 'The Angular release bundle was not found.' }
$localBundle = Join-Path $source ("ClientApp\dist\browser\" + $bundle)
$expectedBundle = (Get-FileHash -LiteralPath $localBundle).Hash
if (!(Test-Path -LiteralPath (Join-Path $destination 'web.config'))) { throw 'The live IIS configuration file is missing.' }

$configuration = Join-Path $destination 'web.config';
$configurationHash = (Get-FileHash -LiteralPath $configuration).Hash

function Invoke-ProductionSql([string] $Query, [string] $InputPath) {
    $arguments = @('-S','lpc:localhost','-d','LeagueScrambler','-E','-C','-b','-W','-h','-1')
    if ($InputPath) { $arguments += @('-i',$InputPath) } else { $arguments += @('-Q',$Query) }
    $output = & sqlcmd.exe @arguments
    if ($LASTEXITCODE -ne 0) { throw "Production SQL command failed ($LASTEXITCODE). $output" }
    $output
}
$catalogGuard = @"
SET NOCOUNT ON;
IF DB_NAME() <> N'LeagueScrambler' OR CONVERT(nvarchar(128), SERVERPROPERTY('MachineName')) <> N'DESKTOP-UN67OEK'
    THROW 51120, 'Unexpected production SQL instance or catalog.', 1;
"@
$schema = Invoke-ProductionSql -Query ($catalogGuard + @"

IF OBJECT_ID(N'dbo.EventFacility',N'U') IS NULL OR OBJECT_ID(N'dbo.FacilityProviderIdentity',N'U') IS NULL
    OR COL_LENGTH(N'dbo.LeagueType',N'IsActive') IS NULL OR OBJECT_ID(N'dbo.LeagueScheduleEvent',N'U') IS NULL
    THROW 51121, 'An earlier facility, event status or scheduling migration is missing.', 1;
SELECT name FROM (VALUES
 ('007-LeagueFormat.sql',CASE WHEN COL_LENGTH('dbo.LeagueType','Format') IS NULL THEN 1 ELSE 0 END),
 ('008-CasualSessions.sql',CASE WHEN OBJECT_ID('dbo.CasualSession') IS NULL THEN 1 ELSE 0 END),
 ('009-LadderWeeks.sql',CASE WHEN OBJECT_ID('dbo.LadderWeek') IS NULL THEN 1 ELSE 0 END),
 ('010-LadderScoreCorrections.sql',CASE WHEN OBJECT_ID('dbo.LadderScoreCorrection') IS NULL THEN 1 ELSE 0 END),
 ('011-LadderAttendanceReview.sql',CASE WHEN COL_LENGTH('dbo.LadderWeek','AttendanceReviewedUtc') IS NULL
   OR COL_LENGTH('dbo.LadderWeek','AttendanceReviewedBy') IS NULL OR COL_LENGTH('dbo.LadderWeekSlot','SubPlaying') IS NULL
   OR COL_LENGTH('dbo.LadderWeekSlot','SubstituteName') IS NULL THEN 1 ELSE 0 END)
) AS checks(name,pending) WHERE pending=1 ORDER BY name;
"@)
$pending = @($schema | ForEach-Object { "$_".Trim() } | Where-Object { $_ -match '^01[01]-|^00[789]-' })
$migrations = @($pending | ForEach-Object { (Resolve-Path -LiteralPath (Join-Path $root "migrations\$_")).Path })
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path (Join-Path $env:LOCALAPPDATA 'LeagueHubProductionBackups') ("LeagueHub-$stamp-"+$commit.Substring(0,12))
if (Test-Path -LiteralPath $backup) { throw 'A backup with this timestamp already exists.' }

function Copy-Application([string] $From, [string] $To, [bool] $PreserveConfig) {
    $options = @('/E','/XJ','/R:2','/W:2','/NP','/NFL','/NDL')
    if ($PreserveConfig) { $options += @('/XF','web.config','appsettings*.json','.env','app_offline.htm') }
    & robocopy.exe $From $To @options
    if ($LASTEXITCODE -ge 8) { throw "Application file copy failed ($LASTEXITCODE)." }
}

function Get-LiveManifest {
    $header = Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + '?release=' + $commit) -TimeoutSec 30
    if ($header.StatusCode -ne 200 -or $header.Content -notmatch [regex]::Escape($bundle)) { return $false }
    $file = Join-Path $backup 'live-bundle.js'
    Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + $bundle) -OutFile $file -TimeoutSec 30
    if ((Get-FileHash -LiteralPath $file).Hash -ne $expectedBundle) { return $false }
    return (Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + 'api/facilities/count') -TimeoutSec 30).StatusCode -eq 200
}

$siteTouched = $false
$filesBackedUp = $false
try {
    $siteTouched = $true
    Stop-WebAppPool -Name $pool
    for ($i=0; $i -lt 30 -and (Get-WebAppPoolState -Name $pool).Value -ne 'Stopped'; $i++) { Start-Sleep -Seconds 1 }
    if ((Get-WebAppPoolState -Name $pool).Value -ne 'Stopped') { throw 'IIS application pool did not stop.' }
    $oldAssembly = Get-Item -LiteralPath (Join-Path $destination $assembly)
    Copy-Application $destination (Join-Path $backup 'app') $false
    $filesBackedUp = $true
    @{ previousProductVersion=$oldAssembly.VersionInfo.ProductVersion; previousAssemblySha256=(Get-FileHash $oldAssembly.FullName).Hash;
       replacementCommit=$commit; pendingMigrations=$pending; site=$site.Name; pool=$pool } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'release.json')

    if ($migrations.Count) {
        Invoke-ProductionSql -Query ($catalogGuard + @"

DECLARE @dir nvarchar(2048)=CONVERT(nvarchar(2048),SERVERPROPERTY('InstanceDefaultBackupPath'));
IF NULLIF(@dir,N'') IS NULL THROW 51122,'The SQL Server backup directory is unavailable.',1;
DECLARE @file nvarchar(260)=CONCAT(@dir, CASE WHEN RIGHT(@dir,1) IN (N'\',N'/') THEN N'' ELSE N'\' END,
  N'LeagueScrambler-before-Ladder-$stamp.bak');
BACKUP DATABASE [LeagueScrambler] TO DISK=@file WITH COPY_ONLY, CHECKSUM;
RESTORE VERIFYONLY FROM DISK=@file WITH CHECKSUM;
SELECT @file AS VerifiedBackup;
"@) | Set-Content -LiteralPath (Join-Path $backup 'sql-backup.txt')
        $driver = Join-Path $backup 'apply-migrations.sql'
        $directives = @(':on error exit', $catalogGuard, 'SET XACT_ABORT ON; BEGIN TRANSACTION;', 'GO')
        foreach ($migration in $migrations) { $directives += @((':r "' + $migration + '"'),'GO') }
        $directives += @(
            "IF COL_LENGTH('dbo.LadderWeek','AttendanceReviewedUtc') IS NULL OR COL_LENGTH('dbo.LadderWeek','AttendanceReviewedBy') IS NULL OR COL_LENGTH('dbo.LadderWeekSlot','SubstituteName') IS NULL OR COL_LENGTH('dbo.LadderWeekSlot','SubPlaying') IS NULL THROW 51124,'Ladder schema verification failed.',1;",
            'COMMIT TRANSACTION;','GO'
        )
        Set-Content -LiteralPath $driver -Value $directives -Encoding Ascii
        Invoke-ProductionSql -InputPath $driver | Out-Host
    }

    Copy-Application $source $destination $true
    if ((Get-FileHash -LiteralPath $configuration).Hash -ne $configurationHash) { throw 'The live web.config changed during copy.' }
    Start-WebAppPool -Name $pool
    $healthy = $false
    for ($i=0; $i -lt 8 -and !$healthy; $i++) {
        try { $healthy = Get-LiveManifest } catch { $healthy = $false }
        if (!$healthy) { Start-Sleep -Seconds 4 }
    }
    if (!$healthy) { throw 'The live origin did not return the verified Angular bundle and health endpoint.' }
    Get-WinEvent -FilterHashtable @{LogName='Application'; StartTime=[datetime]::ParseExact($stamp,'yyyyMMdd-HHmmss',$null)} -ErrorAction SilentlyContinue |
        Where-Object ProviderName -Match 'ASP.NET Core|IIS' | Select-Object TimeCreated,ProviderName,Id,LevelDisplayName |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'iis-events.json')
    Write-Host "Deployment healthy. Commit $commit. Backup $backup"
    if ($pending.Count) { Write-Host ('Applied: ' + ($pending -join ', ')) }
} catch {
    $failure = $_
    if ($siteTouched) {
        try {
            if ($filesBackedUp) {
                if ((Get-WebAppPoolState -Name $pool).Value -ne 'Stopped') { Stop-WebAppPool -Name $pool }
                Copy-Application (Join-Path $backup 'app') $destination $true
            }
        } finally {
            if ((Get-WebAppPoolState -Name $pool).Value -ne 'Started') { Start-WebAppPool -Name $pool }
        }
    }
    throw "Release failed. The pool was restarted and backed-up application files were restored where available. Additive SQL changes are retained. Backup: $backup. $failure"
}

[CmdletBinding()]
param([Parameter(Mandatory)][string] $ReleaseRoot, [string] $ProductionConnectionBackup,
    [ValidateRange(1,2147483647)][int] $SaturdayPickupOrganizerId)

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
$releaseAssembly = Get-Item -LiteralPath (Join-Path $source $assembly)
if ($releaseAssembly.VersionInfo.ProductVersion -notlike "*+$commit") {
    throw 'The release assembly does not identify the staged commit.'
}
$expectedAssembly = (Get-FileHash -LiteralPath $releaseAssembly.FullName).Hash
if (!(Test-Path -LiteralPath (Join-Path $destination 'web.config'))) { throw 'The live IIS configuration file is missing.' }

$configuration = Join-Path $destination 'web.config'
function Confirm-ProductionConnection([bool] $AllowBackup = $false) {
    $connectionStage = 'reading live configuration'
    try {
        [xml]$xml = Get-Content -LiteralPath $configuration -Raw
        $setting = @($xml.SelectNodes("//aspNetCore/environmentVariables/environmentVariable[@name='LEAGUESCRAMBLER_DB_CONNECTION']"))
        if ($setting.Count -gt 1) { throw 'Duplicate setting' }
        $value = if ($setting.Count -eq 1) { $setting[0].GetAttribute('value') }
        elseif (!($AllowBackup -and $ProductionConnectionBackup)) {
            $name = 'LEAGUESCRAMBLER_DB_CONNECTION'
            $effective = Get-WebConfigurationProperty -PSPath ('IIS:\Sites\'+$site.Name) -Name 'value' -Filter (
                "system.webServer/aspNetCore/environmentVariables/environmentVariable[@name='$name']") -ErrorAction SilentlyContinue
            if ($effective.Value) { $effective.Value } else {
                $poolSetting = Get-WebConfigurationProperty -PSPath 'MACHINE/WEBROOT/APPHOST' -Name 'value' -Filter (
                    "system.applicationHost/applicationPools/add[@name='$pool']/environmentVariables/add[@name='$name']") -ErrorAction SilentlyContinue
                if ($poolSetting.Value) { $poolSetting.Value } else { [Environment]::GetEnvironmentVariable($name,'Machine') }
            }
        }
        $fromBackup = !$value -and $AllowBackup -and $ProductionConnectionBackup
        if ($fromBackup) {
            $connectionStage = 'reading the verified backup setting'
            [xml]$previous = Get-Content -LiteralPath $ProductionConnectionBackup -Raw
            $knownSetting = @($previous.SelectNodes("//aspNetCore/environmentVariables/environmentVariable[@name='LEAGUESCRAMBLER_DB_CONNECTION']"))
            if ($knownSetting.Count -ne 1) { throw 'Missing or duplicate backup setting' }
            $value = $knownSetting[0].GetAttribute('value')
        }
        $connectionStage = 'validating the database target'
        $connection = [System.Data.SqlClient.SqlConnectionStringBuilder]::new($value)
        if ($connection.DataSource -notin @('localhost','lpc:localhost') -or $connection.InitialCatalog -ne 'LeagueScrambler' -or
            $connection.IntegratedSecurity -or !$connection.UserID -or !$connection.Password) { throw 'Unexpected database target or authentication' }
        if ($fromBackup) {
            # Keep the old driver's connection behavior on the same machine without relying on a network certificate.
            $connection['Data Source'] = 'lpc:localhost'
            if (!$connection.ShouldSerialize('Encrypt')) { $connection['Encrypt'] = $false }
            $script:connectionToCarryForward = $connection.ConnectionString
        }
        $client = [System.Data.SqlClient.SqlConnection]::new($connection.ConnectionString)
        try {
            $connectionStage = 'opening the production SQL connection'
            $client.Open()
            $probe = $client.CreateCommand()
            $probe.CommandText = "SELECT CONCAT(DB_NAME(), '/', CONVERT(nvarchar(40),CONNECTIONPROPERTY('net_transport')))"
            $target = $probe.ExecuteScalar()
            if ($target -notlike 'LeagueScrambler/*' -or
                ($connection.DataSource -eq 'lpc:localhost' -and $target -ne 'LeagueScrambler/Shared memory')) {
                throw 'Wrong connected database or transport'
            }
        } finally { $client.Dispose() }
    } catch { throw 'Production IIS does not supply a working localhost LeagueScrambler SQL-authenticated connection for the new release.' + " Preflight stage: $connectionStage." }
}
$script:connectionToCarryForward = $null
Confirm-ProductionConnection $true
function Get-HealthyLeagueIds {
    $response = Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + 'api/ScrambleData/GetLeagues') -TimeoutSec 30
    if ($response.StatusCode -ne 200 -or $response.Content.TrimStart()[0] -ne '[') { throw 'GetLeagues did not return a JSON collection.' }
    $collection = ConvertFrom-Json -InputObject $response.Content
    if (!$collection -or @($collection | Where-Object { !$_.id -or !$_.leagueName }).Count) { throw 'The league collection is empty or invalid.' }
    $auth = Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + 'api/Login/isauthenticated') -TimeoutSec 30
    if ($auth.StatusCode -ne 200 -or $auth.Content.Trim() -ne 'false') { throw 'The anonymous authentication health check failed.' }
    $collection | ForEach-Object id
}
$baselineLeagueIds = @(Get-HealthyLeagueIds)
$baselinePage = Invoke-WebRequest -UseBasicParsing -Uri $siteUrl -TimeoutSec 30
$baselineBundle = [regex]::Match($baselinePage.Content,'main-[\w-]+\.js').Value
if (!$baselineBundle) { throw 'The current live Angular bundle could not be identified.' }
Write-Host "Baseline healthy ($($baselineLeagueIds.Count) leagues and anonymous authentication verified). Bundle $baselineBundle"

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
   OR COL_LENGTH('dbo.LadderWeekSlot','SubstituteName') IS NULL THEN 1 ELSE 0 END),
 ('012-LadderRuleChanges.sql',CASE WHEN OBJECT_ID('dbo.LadderRuleChange','U') IS NULL THEN 1 ELSE 0 END),
 ('013-LadderWeekReview.sql',CASE WHEN OBJECT_ID('dbo.LadderWeekReview','U') IS NULL THEN 1 ELSE 0 END),
 ('014-LeagueNightWorkflow.sql',CASE WHEN OBJECT_ID('dbo.LeagueNightWorkflow','U') IS NULL THEN 1 ELSE 0 END),
 ('015-HistoricalSeason.sql',CASE WHEN OBJECT_ID('dbo.HistoricalSeason','U') IS NULL THEN 1 ELSE 0 END),
 ('016-HistoricalIdentityAudit.sql',CASE WHEN OBJECT_ID('dbo.HistoricalIdentityAudit','U') IS NULL THEN 1 ELSE 0 END),
 ('017-HistoricalActivityClassification.sql',CASE WHEN OBJECT_ID('dbo.HistoricalActivityClassification','U') IS NULL THEN 1 ELSE 0 END),
 ('018-HistoricalEventClosure.sql',CASE WHEN OBJECT_ID('dbo.HistoricalEventClosure','U') IS NULL THEN 1 ELSE 0 END),
 ('019-PickupSeries.sql',CASE WHEN COL_LENGTH('dbo.PickupSession','SeriesId') IS NULL OR OBJECT_ID('dbo.PickupScoreRevision','U') IS NULL OR COL_LENGTH('dbo.PickupSeriesPlayer','DisplayName') IS NULL THEN 1 ELSE 0 END),
 ('021-RotatingPairs.sql',CASE WHEN OBJECT_ID('dbo.RotatingPairsRevision','U') IS NULL THEN 1 ELSE 0 END),
 ('020-PickupSeriesRegistration.sql',CASE WHEN COL_LENGTH('dbo.PickupSeries','RegistrationEnabled') IS NULL OR COL_LENGTH('dbo.PickupRegistration','SeriesRsvp') IS NULL THEN 1 ELSE 0 END),
 ('022-PickupScrambleLifecycle.sql',CASE WHEN COL_LENGTH('dbo.PickupGameSet','IsActive') IS NULL
   OR COL_LENGTH('dbo.PickupGameSet','RemovedUtc') IS NULL OR COL_LENGTH('dbo.PickupGameSet','RemovedBy') IS NULL
   OR COL_LENGTH('dbo.PickupRegistration','AttendanceTouched') IS NULL THEN 1 ELSE 0 END),
 ('023-PickupSeriesPlayerVisibility.sql',CASE WHEN COL_LENGTH('dbo.PickupSeriesPlayer','HiddenFromDefaultSignIn') IS NULL THEN 1 ELSE 0 END),
 ('024-KingQueenPriorityHistory.sql',CASE WHEN OBJECT_ID('dbo.KingQueenPriorityHistory','U') IS NULL THEN 1 ELSE 0 END),
 ('002-team-score-corrections.sql',CASE WHEN COL_LENGTH('dbo.LeagueTeamScore','GameNumber') IS NULL
   OR COL_LENGTH('dbo.LeagueTeamScore','CorrectionVersion') IS NULL OR OBJECT_ID('dbo.LeagueTeamScoreCorrection','U') IS NULL THEN 1 ELSE 0 END)
) AS checks(name,pending) WHERE pending=1 ORDER BY name;
"@)
function Get-ProductionLeagueIds([bool] $PublicOnly) {
    $condition = if ($PublicOnly) { ' WHERE IsActive = 1' } else { '' }
    $query = $catalogGuard + ' SELECT ID FROM dbo.LeagueType' + $condition + ' ORDER BY ID;'
    Invoke-ProductionSql -Query $query | ForEach-Object {
        $id = "$_".Trim()
        if ($id -match '^\d+$') { [int]$id }
    }
}
$baselineDatabaseIds = @(Get-ProductionLeagueIds $false)
$expectedPublicIds = @(Get-ProductionLeagueIds $true)
if (!$expectedPublicIds.Count -or @($baselineLeagueIds | Where-Object { $_ -notin $baselineDatabaseIds }).Count) {
    throw 'The baseline league API does not match the production database.'
}
$pending = @($schema | ForEach-Object { "$_".Trim() } | Where-Object { $_ -match '^(?:(?:00[789]|01[0-9]|02[0-4])-|002-team-score-corrections\.sql$)' })
$migrations = @($pending | ForEach-Object { (Resolve-Path -LiteralPath (Join-Path $root "migrations\$_")).Path })
$ratingPublicationReady = @"
(OBJECT_ID(N'dbo.WsrSportReview',N'U') IS NOT NULL AND OBJECT_ID(N'dbo.WsrPublication',N'U') IS NOT NULL
 AND OBJECT_ID(N'dbo.WsrRun',N'U') IS NOT NULL AND OBJECT_ID(N'dbo.WsrPlayer',N'U') IS NOT NULL
 AND OBJECT_ID(N'dbo.WsrGame',N'U') IS NOT NULL AND OBJECT_ID(N'dbo.WsrGamePlayer',N'U') IS NOT NULL
 AND OBJECT_ID(N'dbo.WsrIssue',N'U') IS NOT NULL
 AND EXISTS (SELECT 1 FROM sys.indexes WHERE object_id=OBJECT_ID(N'dbo.WsrIssue') AND name=N'IX_WsrIssue_Run'))
"@
$ratingRevisionsReady = @"
(CHANGE_TRACKING_CURRENT_VERSION() IS NOT NULL AND COL_LENGTH(N'dbo.WsrPublication',N'Enabled') IS NOT NULL
 AND COL_LENGTH(N'dbo.WsrPublication',N'ProcessedRevision') IS NOT NULL AND COL_LENGTH(N'dbo.WsrPublication',N'ScannedDate') IS NOT NULL
 AND COL_LENGTH(N'dbo.WsrPublication',N'Progress') IS NOT NULL AND COL_LENGTH(N'dbo.WsrPublication',N'RetryAfterUtc') IS NOT NULL
 AND COL_LENGTH(N'dbo.WsrPublication',N'FailureCount') IS NOT NULL AND COL_LENGTH(N'dbo.WsrRun',N'SkillHash') IS NOT NULL
 AND COL_LENGTH(N'dbo.WsrRun',N'SourceRevision') IS NOT NULL
 AND (SELECT COUNT(*) FROM sys.change_tracking_tables tracking JOIN sys.tables source ON source.object_id=tracking.object_id
      WHERE source.schema_id=SCHEMA_ID(N'dbo') AND source.name IN
      (N'WsrSportReview',N'EventFacility',N'LeagueType',N'HistoricalActivityClassification',N'HistoricalSeason',N'HistoricalIdentityAudit',
       N'LeagueSettings',N'LeagueTeamScore',N'LeagueTeam',N'LeagueSchedule',N'KingQueenTeam',N'KingQueenPlayer',N'KingQueenRoundScores',
       N'LeagueNightScramble',N'PlayerSignIn',N'PickupGameSet',N'PickupSession',N'PickupSeries',N'RotatingPairsRevision',
       N'TournamentConfiguration',N'TournamentRound',N'LadderWeek',N'LadderWeekSlot',N'LadderGame',N'Player'))=25)
"@
$ratingPending = @(Invoke-ProductionSql -Query ($catalogGuard + @"

IF NOT $ratingPublicationReady SELECT '001-rating-publication.sql';
IF NOT $ratingRevisionsReady SELECT '002-rating-source-revisions.sql';
"@) | ForEach-Object { "$_".Trim() } | Where-Object { $_ -in @('001-rating-publication.sql','002-rating-source-revisions.sql') })
$ratingMigrations = @($ratingPending | ForEach-Object { (Resolve-Path -LiteralPath (Join-Path $root "migrations\$_")).Path })
$pickupConversion = if ($SaturdayPickupOrganizerId) {
    (Resolve-Path -LiteralPath (Join-Path $root 'migrations\Convert-SaturdayPickupSeries.sql')).Path
}
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backup = Join-Path (Join-Path $env:LOCALAPPDATA 'LeagueHubProductionBackups') ("LeagueHub-$stamp-"+$commit.Substring(0,12))
if (Test-Path -LiteralPath $backup) { throw 'A backup with this timestamp already exists.' }

function Copy-Application([string] $From, [string] $To, [bool] $PreserveConfig) {
    $options = @('/E','/XJ','/R:2','/W:2','/NP','/NFL','/NDL')
    if (!$PreserveConfig) { $options += '/COPY:DATS' }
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
    Confirm-ProductionConnection
    $liveLeagueIds = @(Get-HealthyLeagueIds)
    if (Compare-Object $expectedPublicIds $liveLeagueIds) { throw 'The public league list differs from the active leagues in production SQL.' }
    if (Compare-Object $baselineDatabaseIds @(Get-ProductionLeagueIds $false)) { throw 'The set of saved leagues changed in production SQL.' }
    Write-Host "Verified $($liveLeagueIds.Count) active public leagues and $($baselineDatabaseIds.Count) saved leagues."
    $facilities = Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + 'api/facilities/count') -TimeoutSec 30
    if ($facilities.StatusCode -ne 200) { return $false }
    $seriesResponse = Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + 'api/pickup/series') -TimeoutSec 30
    if ($seriesResponse.StatusCode -ne 200 -or !$seriesResponse.Content.TrimStart().StartsWith('[')) { return $false }
    if ($SaturdayPickupOrganizerId) {
        $saturday = @(($seriesResponse.Content | ConvertFrom-Json) | Where-Object Name -eq 'Saturday Pickup')
        if ($saturday.Count -ne 1 -or $saturday[0].weekday -ne 6 -or $saturday[0].status -ne 'Active') { return $false }
        $details = Invoke-RestMethod -Uri ($siteUrl + 'api/pickup/series/' + $saturday[0].id) -TimeoutSec 30
        if ($details.registrationEnabled -ne $true -or $details.manage -ne $false) { return $false }
    }
    return $true
}

# Compare the stored score values and identities while IIS writers are stopped.
$scoreSnapshotQuery = $catalogGuard + @"

SELECT CONCAT(COUNT_BIG(*),N':',CONVERT(varchar(64),HASHBYTES('SHA2_256',
    (SELECT Id, LeagueTeamId, OpponentsLeagueTeamId, Date, TeamScore, WonGame
     FROM dbo.LeagueTeamScore ORDER BY Id FOR JSON PATH)),2))
FROM dbo.LeagueTeamScore;
"@

$pickupLifecycleVerification = @"
IF EXISTS (
    SELECT 1
    FROM (VALUES
        ('PickupGameSet','IsActive','bit',0,'1'),
        ('PickupGameSet','RemovedUtc','datetimeoffset',1,NULL),
        ('PickupGameSet','RemovedBy','int',1,NULL),
        ('PickupRegistration','AttendanceTouched','bit',0,'0'),
        ('PickupSeriesPlayer','HiddenFromDefaultSignIn','bit',0,'0')
    ) AS expected(TableName,ColumnName,TypeName,IsNullable,DefaultValue)
    LEFT JOIN sys.columns c ON c.object_id=OBJECT_ID(N'dbo.'+expected.TableName) AND c.name=expected.ColumnName
    LEFT JOIN sys.default_constraints d ON d.object_id=c.default_object_id
    WHERE c.column_id IS NULL OR TYPE_NAME(c.user_type_id)<>expected.TypeName OR c.is_nullable<>expected.IsNullable
        OR COALESCE(REPLACE(REPLACE(REPLACE(d.definition,'(',''),')',''),' ',''),'')<>COALESCE(expected.DefaultValue,'')
)
    THROW 51128, 'Pickup scramble lifecycle or roster visibility schema verification failed.', 1;
"@
$siteTouched = $false
$filesBackedUp = $false
$copyStarted = $false
try {
    $siteTouched = $true
    Stop-WebAppPool -Name $pool
    for ($i=0; $i -lt 30 -and (Get-WebAppPoolState -Name $pool).Value -ne 'Stopped'; $i++) { Start-Sleep -Seconds 1 }
    if ((Get-WebAppPoolState -Name $pool).Value -ne 'Stopped') { throw 'IIS application pool did not stop.' }
    $oldAssembly = Get-Item -LiteralPath (Join-Path $destination $assembly)
    Copy-Application $destination (Join-Path $backup 'app') $false
    $backupConfig = Join-Path $backup 'app\web.config'
    $backupAssembly = Join-Path (Join-Path $backup 'app') $assembly
    if ((Get-FileHash -LiteralPath $backupConfig).Hash -ne $configurationHash -or
        (Get-FileHash -LiteralPath $backupAssembly).Hash -ne (Get-FileHash -LiteralPath $oldAssembly.FullName).Hash) {
        throw 'The application backup failed validation.'
    }
    $filesBackedUp = $true
    @{ previousProductVersion=$oldAssembly.VersionInfo.ProductVersion; previousAssemblySha256=(Get-FileHash $oldAssembly.FullName).Hash;
       replacementCommit=$commit; pendingMigrations=@($pending + $ratingPending); site=$site.Name; pool=$pool } |
        ConvertTo-Json | Set-Content -LiteralPath (Join-Path $backup 'release.json')

    Invoke-ProductionSql -Query ($catalogGuard + @"

DECLARE @dir nvarchar(2048)=CONVERT(nvarchar(2048),SERVERPROPERTY('InstanceDefaultBackupPath'));
IF NULLIF(@dir,N'') IS NULL THROW 51122,'The SQL Server backup directory is unavailable.',1;
DECLARE @file nvarchar(260)=CONCAT(@dir, CASE WHEN RIGHT(@dir,1) IN (N'\',N'/') THEN N'' ELSE N'\' END,
  N'LeagueScrambler-before-release-$stamp.bak');
BACKUP DATABASE [LeagueScrambler] TO DISK=@file WITH COPY_ONLY, CHECKSUM;
RESTORE VERIFYONLY FROM DISK=@file WITH CHECKSUM;
SELECT @file AS VerifiedBackup;
"@) | Set-Content -LiteralPath (Join-Path $backup 'sql-backup.txt')
    $scoreSnapshot = (Invoke-ProductionSql -Query $scoreSnapshotQuery | Out-String).Trim()
    if ($scoreSnapshot -notmatch '^\d+:[0-9A-F]{64}$') { throw 'Could not verify the production league score snapshot.' }
    $scoreSnapshot | Set-Content -LiteralPath (Join-Path $backup 'league-scores-before.txt')
    if ($migrations.Count -or $pickupConversion) {
        $driver = Join-Path $backup 'apply-migrations.sql'
        $directives = @(':on error exit', $catalogGuard, 'SET XACT_ABORT ON; BEGIN TRANSACTION;',
            "EXEC sys.sp_set_session_context @key=N'PickupProductionRelease', @value=1;", 'GO')
        foreach ($migration in $migrations) { $directives += @((':r "' + $migration + '"'),'GO') }
        if ($pickupConversion) {
            $directives += @((':setvar SaturdayOrganizerId ' + $SaturdayPickupOrganizerId), (':r "' + $pickupConversion + '"'), 'GO')
        }
        $directives += @(
            "IF NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID('dbo.LeagueTeamScore') AND name='GameNumber' AND TYPE_NAME(user_type_id)='int' AND is_nullable=1) OR NOT EXISTS (SELECT 1 FROM sys.columns WHERE object_id=OBJECT_ID('dbo.LeagueTeamScore') AND name='CorrectionVersion' AND TYPE_NAME(user_type_id)='uniqueidentifier' AND is_nullable=1) OR OBJECT_ID('dbo.LeagueTeamScoreCorrection','U') IS NULL THROW 51127,'League score correction schema verification failed.',1;",
            "IF COL_LENGTH('dbo.LadderWeek','AttendanceReviewedUtc') IS NULL OR COL_LENGTH('dbo.LadderWeek','AttendanceReviewedBy') IS NULL OR COL_LENGTH('dbo.LadderWeekSlot','SubstituteName') IS NULL OR COL_LENGTH('dbo.LadderWeekSlot','SubPlaying') IS NULL OR OBJECT_ID('dbo.LadderRuleChange','U') IS NULL OR OBJECT_ID('dbo.LadderWeekReview','U') IS NULL THROW 51124,'Ladder schema verification failed.',1;",
            "IF OBJECT_ID('dbo.LeagueNightWorkflow','U') IS NULL OR OBJECT_ID('dbo.HistoricalSeason','U') IS NULL OR OBJECT_ID('dbo.HistoricalIdentityAudit','U') IS NULL OR OBJECT_ID('dbo.HistoricalActivityClassification','U') IS NULL OR OBJECT_ID('dbo.HistoricalEventClosure','U') IS NULL THROW 51125,'Historical and league night schema verification failed.',1;",
            "IF COL_LENGTH('dbo.PickupSession','SeriesId') IS NULL OR OBJECT_ID('dbo.PickupScoreRevision','U') IS NULL OR COL_LENGTH('dbo.PickupSeriesPlayer','DisplayName') IS NULL OR COL_LENGTH('dbo.PickupSeries','RegistrationEnabled') IS NULL OR COL_LENGTH('dbo.PickupRegistration','SeriesRsvp') IS NULL THROW 51126,'Pickup schema verification failed.',1;",
            $pickupLifecycleVerification,
            'COMMIT TRANSACTION;','GO'
        )
        Set-Content -LiteralPath $driver -Value $directives -Encoding Ascii
        Invoke-ProductionSql -InputPath $driver | Out-Host
    } else {
        Invoke-ProductionSql -Query ($catalogGuard + [Environment]::NewLine + $pickupLifecycleVerification) | Out-Host
    }

    # Enabling database change tracking requires ALTER DATABASE outside the migration transaction.
    foreach ($migration in $ratingMigrations) {
        $driver = Join-Path $backup ('apply-' + (Split-Path -Leaf $migration))
        Set-Content -LiteralPath $driver -Encoding Ascii -Value @(':on error exit', $catalogGuard, 'GO', (':r "' + $migration + '"'), 'GO')
        Invoke-ProductionSql -InputPath $driver | Out-Host
    }
    Invoke-ProductionSql -Query ($catalogGuard + @"

IF NOT $ratingPublicationReady OR NOT $ratingRevisionsReady
    THROW 51129,'Wallyball ratings schema or source change tracking verification failed.',1;
IF NOT EXISTS(SELECT 1 FROM dbo.WsrPublication WHERE Id=1)
    THROW 51130,'The Wallyball ratings publication record is missing.',1;
"@) | Out-Host

    $updatedScoreSnapshot = (Invoke-ProductionSql -Query $scoreSnapshotQuery | Out-String).Trim()
    $updatedScoreSnapshot | Set-Content -LiteralPath (Join-Path $backup 'league-scores-after.txt')
    if ($updatedScoreSnapshot -cne $scoreSnapshot) { throw 'Existing league score rows changed during migration.' }

    $copyStarted = $true
    Copy-Application $source $destination $true
    if ((Get-FileHash -LiteralPath (Join-Path $destination $assembly)).Hash -ne $expectedAssembly) {
        throw 'The deployed assembly does not match the verified release package.'
    }
    if ((Get-FileHash -LiteralPath $configuration).Hash -ne $configurationHash) { throw 'The live web.config changed during copy.' }
    if ($script:connectionToCarryForward) {
        try {
            $finalConfig = [xml]::new()
            $finalConfig.PreserveWhitespace = $true
            $finalConfig.Load($configuration)
            $hostNode = $finalConfig.SelectSingleNode('//aspNetCore')
            $variables = $hostNode.SelectSingleNode('environmentVariables')
            if (!$variables) {
                $variables = $finalConfig.CreateElement('environmentVariables')
                [void]$hostNode.AppendChild($variables)
            }
            $variable = $finalConfig.CreateElement('environmentVariable')
            $variable.SetAttribute('name','LEAGUESCRAMBLER_DB_CONNECTION')
            $variable.SetAttribute('value',$script:connectionToCarryForward)
            [void]$variables.AppendChild($variable)
            $finalConfig.Save($configuration)
            Write-Host 'Restored the verified production SQL credentials with a same-machine shared-memory connection.'
        } catch { throw 'Could not restore the verified production database setting.' }
    }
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
    if ($pending.Count -or $ratingPending.Count) { Write-Host ('Applied: ' + (($pending + $ratingPending) -join ', ')) }
} catch {
    $failure = $_
    if ($siteTouched) {
        try {
            if ($filesBackedUp -and $copyStarted) {
                if ((Get-WebAppPoolState -Name $pool).Value -ne 'Stopped') { Stop-WebAppPool -Name $pool }
                Copy-Application (Join-Path $backup 'app') $destination $false
            }
        } finally {
            if ((Get-WebAppPoolState -Name $pool).Value -ne 'Started') { Start-WebAppPool -Name $pool }
        }
    }
    if ($siteTouched) {
        $recovered = $false
        for ($i=0; $i -lt 8 -and !$recovered; $i++) {
            try {
                $restored = Invoke-WebRequest -UseBasicParsing -Uri ($siteUrl + '?recovery=' + $stamp) -TimeoutSec 20
                $restoredIds = @(Get-HealthyLeagueIds)
                $recovered = $restored.Content -match [regex]::Escape($baselineBundle) -and
                    !@($baselineLeagueIds | Where-Object { $_ -notin $restoredIds }).Count
            } catch { $recovered = $false }
            if (!$recovered) { Start-Sleep -Seconds 3 }
        }
        if (!$recovered) { throw "Release failed and baseline health could not be verified. Inspect IIS immediately. Backup: $backup." }
        Write-Host 'The previous application and league collection passed recovery checks.'
    }
    throw "Release failed. Existing database data and additive migrations are retained. Backup: $backup. $failure"
}

param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference = 'Stop'
$positions = Import-Csv -LiteralPath (Join-Path $Directory RotatingPairsOfficialPoints.csv)
# The live IIS configuration establishes the catalog. Use the current Windows user for SELECTs.
[xml]$config = [IO.File]::ReadAllText('C:\inetpub\wwwroot\NewLeagueScrambler\web.config')
$settings = @($config.SelectNodes("//aspNetCore/environmentVariables/environmentVariable[@name='LEAGUESCRAMBLER_DB_CONNECTION']"))
if ($settings.Count -ne 1) { throw 'Cannot verify the production target.' }
$target = [Data.SqlClient.SqlConnectionStringBuilder]::new($settings[0].GetAttribute('value'))
if ($target.DataSource -ine 'lpc:localhost' -or $target.InitialCatalog -cne 'LeagueScrambler') { throw 'Unexpected production target.' }
$reviewConnection=[Data.SqlClient.SqlConnectionStringBuilder]::new()
$reviewConnection['Data Source']=$target.DataSource
$reviewConnection['Initial Catalog']=$target.InitialCatalog
$reviewConnection['Integrated Security']=$true
$reviewConnection['ApplicationIntent']='ReadOnly'
$reviewConnection['Application Name']='RotatingPairsIdentityReview'
$conn=[Data.SqlClient.SqlConnection]::new($reviewConnection.ConnectionString)
$conn.Open()
try {
    $cmd = $conn.CreateCommand()
    $cmd.CommandText = "SELECT CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))+'|'+DB_NAME()"
    if ($cmd.ExecuteScalar() -cne ($env:COMPUTERNAME+'|LeagueScrambler')) { throw 'Unexpected SQL identity.' }
    $cmd.CommandText = "SELECT CASE WHEN OBJECT_ID('dbo.RotatingPairsRevision','U') IS NULL THEN 0 ELSE 1 END"
    $schemaReady=[bool]$cmd.ExecuteScalar()
    $cmd.CommandText = "SELECT ID,LeagueName,IsActive,Format FROM dbo.LeagueType WHERE Format=5 OR LeagueName LIKE '%Rotating%Pair%' OR LeagueName LIKE '%Pair%Wallyball%'"
    $candidateReader=$cmd.ExecuteReader()
    $existing=@(while($candidateReader.Read()){
        [pscustomobject]@{Id=$candidateReader.GetInt32(0);Name=$candidateReader.GetString(1);Active=$candidateReader.GetBoolean(2);Format=[int]$candidateReader.GetValue(3)}
    })
    $candidateReader.Dispose()
    $cmd.CommandText = @'
SELECT p.Id,p.FirstName,p.LastName,
 (SELECT STRING_AGG(CONVERT(varchar(max),u.UserId),',') FROM dbo.UsersPlayer u WHERE u.PlayerId=p.Id) LinkedAccount,
 (SELECT STRING_AGG(CONVERT(nvarchar(max),a.HistoricalName),'; ') FROM dbo.HistoricalIdentityAudit a WHERE a.PlayerId=p.Id) HistoricalNames,
 (SELECT STRING_AGG(CONVERT(nvarchar(max),l.LeagueName),'; ') FROM dbo.PlayersLeague m JOIN dbo.LeagueType l ON l.ID=m.LeagueID WHERE m.PlayerID=p.Id) Leagues
FROM dbo.Player p ORDER BY p.Id
'@
    $reader=$cmd.ExecuteReader()
    $players=[Data.DataTable]::new()
    try { $players.Load($reader) } finally { $reader.Dispose() }
} finally { $conn.Dispose() }
$aliases=@{Chris=@('Christopher');Dave=@('David');Mike=@('Michael');Nick=@('Nicholas');Tom=@('Thomas');Matt=@('Matthew');Zac=@('Zach','Zachary','Zack');Flori=@('Florent');Sev=@('Severine');Jeffrey=@('Jeff');Jenny=@('Jennifer');James=@('Jim');Andrew=@('Andy');Rebecca=@('Becky');Todd=@('Tod');Stephany=@('Stephanie');Stefanie=@('Stephanie')}
$review=foreach($p in $positions) {
    foreach($sourceName in $p.pair.Split('/')) {
        $tokens=$sourceName.Trim().Split(' ')
        $names=@($tokens[0])+@($aliases[$tokens[0]] | Where-Object { $_ })
        $matches=@($players | Where-Object {
            $row=$_
            $current=$names -contains ([string]$row.FirstName).Trim() -and ($tokens.Count -eq 1 -or ([string]$row.LastName).StartsWith($tokens[-1],[StringComparison]::OrdinalIgnoreCase))
            $historical=@(([string]$row.HistoricalNames).Split(';') | Where-Object {
                $parts=$_.Trim() -split '\s+'
                $parts.Count -ge 2 -and $names -contains $parts[0] -and ($tokens.Count -eq 1 -or $parts[-1].StartsWith($tokens[-1],[StringComparison]::OrdinalIgnoreCase))
            })
            $current -or $historical.Count -gt 0
        })
        $status=if($matches.Count -gt 1){'AMBIGUOUS'}elseif($matches.Count -eq 1){'SUGGESTED'}else{'UNMATCHED'}
        if(!$matches.Count){$matches=@($null)}
        foreach($candidate in $matches){
            [pscustomobject]@{SourcePair=$p.pair;SourcePlayer=$sourceName;CandidateFullName=if($candidate){("$($candidate.FirstName) $($candidate.LastName)").Trim()};CandidatePlayerId=$candidate.Id;
                Evidence=if($candidate){'Name/alias candidate only; no season-specific identity confirmation.'}else{'No candidate under reviewed name variants.'}
                LinkedAccountId=$candidate.LinkedAccount;HistoricalNames=$candidate.HistoricalNames;LeagueMemberships=$candidate.Leagues;
                Confidence=if($candidate){'Low'}else{'Unknown'};Status=$status;OrganizerApprovalRequired=$true}
        }
    }
}
$review | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsIdentityReview.csv)
$counts=@($review | Group-Object SourcePair,SourcePlayer | ForEach-Object {$_.Group[0]} | Group-Object Status | Select-Object Name,Count)
[pscustomobject]@{CheckedUtc=[datetime]::UtcNow.ToString('o');Server=$env:COMPUTERNAME;Database=$target.InitialCatalog;
    Access='SELECT only';Migration021Available=$schemaReady;PotentialExistingLeagues=$existing;PositionsByStatus=$counts;
    ConfirmedPlayerIds=@();ApprovedNewIdentities=@();SourcePositions=56} | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory production-readonly.json)
$counts

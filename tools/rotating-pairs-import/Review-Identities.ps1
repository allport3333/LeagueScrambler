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
 (SELECT COUNT(*) FROM dbo.LeagueTeamPlayer t WHERE t.PlayerId=p.Id) TeamAssignments,
 (SELECT COUNT(*) FROM dbo.KingQueenPlayer t WHERE t.PlayerId=p.Id) KQAssignments,
 (SELECT COUNT(*) FROM dbo.HistoricalSeason h CROSS APPLY OPENJSON(h.Payload,'$.players') WITH(playerId int) j WHERE j.playerId=p.Id) Archives,
 (SELECT STRING_AGG(CONVERT(varchar(max),u.UserId),',') FROM dbo.UsersPlayer u WHERE u.PlayerId=p.Id) LinkedAccount,
 (SELECT STRING_AGG(CONVERT(nvarchar(max),a.HistoricalName),'; ') FROM dbo.HistoricalIdentityAudit a WHERE a.PlayerId=p.Id) HistoricalNames,
 (SELECT STRING_AGG(CONVERT(nvarchar(max),l.LeagueName),'; ') FROM dbo.PlayersLeague m JOIN dbo.LeagueType l ON l.ID=m.LeagueID WHERE m.PlayerID=p.Id) Leagues
FROM dbo.Player p ORDER BY p.Id
'@
    $reader=$cmd.ExecuteReader()
    $players=[Data.DataTable]::new()
    try { $players.Load($reader) } finally { $reader.Dispose() }
} finally { $conn.Dispose() }
$devConn=[Data.SqlClient.SqlConnection]::new('Data Source=lpc:localhost;Initial Catalog=LeagueScramblerDev;Integrated Security=True;ApplicationIntent=ReadOnly')
$devConn.Open()
try{
    $dc=$devConn.CreateCommand()
    $dc.CommandText="SELECT CONVERT(nvarchar(128),SERVERPROPERTY('MachineName'))+'|'+DB_NAME()"
    if($dc.ExecuteScalar() -cne ($env:COMPUTERNAME+'|LeagueScramblerDev')){throw 'Unexpected Development identity'}
    $dc.CommandText='SELECT Id,FirstName,LastName FROM dbo.Player'
    $dr=$dc.ExecuteReader();$development=[Data.DataTable]::new();$development.Load($dr);$dr.Dispose()
}finally{$devConn.Dispose()}
$aliases=@{Brian=@('Bryan');Sami=@('Samantha','Samantha Jo','Sammy');Donni=@('Donny','Donnie');Connor=@('Conor');Julian=@('Julien');Claire=@('Clare');Ashley=@('Ashleigh');Chris=@('Christopher');Dave=@('David');Mike=@('Michael');Nick=@('Nicholas');Tom=@('Thomas');Matt=@('Matthew');Zac=@('Zach','Zachary','Zack');Flori=@('Florent');Sev=@('Severine');Jeffrey=@('Jeff');Jenny=@('Jennifer');James=@('Jim');Andrew=@('Andy');Rebecca=@('Becky');Todd=@('Tod');Stephany=@('Stephanie');Stefanie=@('Stephanie')}
$sharedCrissey=@('Brett/Crissey','Todd/Crissey')
$sourceNames=@($positions | ForEach-Object {$_.pair.Split('/')})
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
        $status='AMBIGUOUS'
        $reason='Confirm the full name or select a candidate.'
        if(!$matches.Count){$status='NOT FOUND';$reason='Supply a full name or another spelling.'}
        elseif($sourceName -ceq 'Terry' -and $p.pair -ceq 'Terry/Rebecca'){
            $matches=@($matches | Where-Object { $_.FirstName -ceq 'Terry' -and $_.LastName -ceq 'Schneff' })
            if($matches.Count -ne 1){throw 'Confirmed Terry Schneff record is not unique'}
            $status='CONFIRMED';$reason='Organizer explicitly confirmed Terry Schneff.'
        }elseif($sourceName -ceq 'Crissey' -and $p.pair -cin $sharedCrissey -and $matches.Count -eq 1 -and $matches[0].FirstName -ceq 'Crissey' -and $matches[0].KQAssignments -gt 0){
            $status='HIGH CONFIDENCE';$reason='Organizer confirmed the same Crissey on both permanent pairs. Unique existing name with verified King Queen history.'
        }elseif(@($sourceNames | Where-Object {$_ -ceq $sourceName}).Count -gt 1){$reason='The same source name appears on two pair rosters. Identify each position separately.'}
        elseif($matches.Count -eq 1){
            $one=$matches[0]
            $history=([string]$one.Leagues -ne '' -or $one.TeamAssignments -gt 0 -or $one.KQAssignments -gt 0 -or $one.Archives -gt 0)
            $distinctive=($tokens[0] -ieq ([string]$one.FirstName).Trim() -or $sourceName -in 'Sev','Flori')
            if($history -and $distinctive){$status='HIGH CONFIDENCE';$reason='Unique matching name or familiar abbreviation, compatible league participation and no competing roster position.'}
            elseif(!$history){$reason='A name matches, but league or score history does not corroborate this candidate.'}
            else{$reason='Only a spelling or nickname variant matches. Confirm this player.'}
        }
        if(!$matches.Count){$matches=@($null)}
        foreach($candidate in $matches){
            $dev=@()
            if($candidate){$dev=@($development | Where-Object { ([string]$_.FirstName).Trim() -ieq ([string]$candidate.FirstName).Trim() -and ([string]$_.LastName).Trim() -ieq ([string]$candidate.LastName).Trim() })}
            [pscustomobject]@{DevelopmentPlayerId=if($dev.Count -eq 1){$dev[0].Id};TeamAssignments=$candidate.TeamAssignments;KQAssignments=$candidate.KQAssignments;ArchivedSeasons=$candidate.Archives;SourcePair=$p.pair;SourcePlayer=$sourceName;CandidateFullName=if($candidate){("$($candidate.FirstName) $($candidate.LastName)").Trim()};CandidatePlayerId=$candidate.Id;
                Evidence=$reason
                LinkedAccountId=$candidate.LinkedAccount;HistoricalNames=$candidate.HistoricalNames;LeagueMemberships=$candidate.Leagues;
                Confidence=$status;Status=$status;OrganizerApprovalRequired=($status -notin 'CONFIRMED','HIGH CONFIDENCE' -or $dev.Count -ne 1)}
        }
    }
}
$review | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsIdentityReview.csv)
$links=@($review | Where-Object {!$_.OrganizerApprovalRequired})
foreach($field in 'DevelopmentPlayerId','CandidatePlayerId'){
    foreach($overlap in $links | Group-Object $field | Where-Object Count -gt 1){
        if($overlap.Count -ne 2 -or @($overlap.Group | Where-Object SourcePlayer -cne 'Crissey').Count -or
            (Compare-Object $sharedCrissey @($overlap.Group.SourcePair))){throw 'Unapproved shared player link.'}
    }
}
$links | Select-Object SourcePair,SourcePlayer,CandidateFullName,CandidatePlayerId,DevelopmentPlayerId,Status,Evidence | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsLinkedIdentities.csv)
$roster=@(Import-Csv -LiteralPath (Join-Path $Directory RotatingPairsRoster.csv))
foreach($row in $roster){
    $link=$links | Where-Object {$_.SourcePair -ceq $row.Pair -and $_.SourcePlayer -ceq $row.Name}
    $row.ConfirmedPlayerId=$link.DevelopmentPlayerId; $row.ConfirmedFullName=$link.CandidateFullName
    $row.Ready=if($link){'Verified Development identity'}else{'Needs confirmation'}
}
$roster | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsRoster.csv)
$mapping=@(foreach($p in $positions){
    $members=@(foreach($name in $p.pair.Split('/')){
        $link=$links | Where-Object {$_.SourcePair -ceq $p.pair -and $_.SourcePlayer -ceq $name}
        [pscustomobject]@{source=$name;sharedPairs=@(if($name -ceq 'Crissey' -and $p.pair -cin $sharedCrissey){$sharedCrissey});fullName=$link.CandidateFullName;developmentId=$link.DevelopmentPlayerId;productionId=$link.CandidatePlayerId}
    })
    [pscustomobject]@{name=$p.pair;division=$p.division;members=$members}
})
$mapping | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory identity-mapping.json)
$review | Where-Object OrganizerApprovalRequired | Group-Object SourcePair,SourcePlayer | ForEach-Object {
    $row=$_.Group[0]; [pscustomobject]@{Pair=$row.SourcePair;Player=$row.SourcePlayer;Candidates=($_.Group | Where-Object CandidatePlayerId | ForEach-Object {"$($_.CandidateFullName) (#$($_.CandidatePlayerId))"}) -join ' / ';Question=$row.Evidence}
} | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsOrganizerQuestions.csv)
$counts=@($review | Group-Object SourcePair,SourcePlayer | ForEach-Object {$_.Group[0]} | Group-Object Status | Select-Object Name,Count)
[pscustomobject]@{CheckedUtc=[datetime]::UtcNow.ToString('o');Server=$env:COMPUTERNAME;Database=$target.InitialCatalog;
    Access='SELECT only';Migration021Available=$schemaReady;PotentialExistingLeagues=$existing;PositionsByStatus=$counts;
    ConfirmedPlayerIds=@($links.CandidatePlayerId | Sort-Object -Unique);ApprovedNewIdentities=@();SourcePositions=56} | ConvertTo-Json -Depth 5 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory production-readonly.json)
$counts

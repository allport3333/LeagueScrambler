param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
function Assert($condition,$message){if(!$condition){throw $message}}
function ReadJson($file){Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $Directory $file) | ConvertFrom-Json}
$review=ReadJson historical-outcomes.json
$db=ReadJson development-readback.json
$season=ReadJson development-season.json
$sum={param($rows,$name) ($rows | Measure-Object -Property $name -Sum).Sum}
Assert ($review.rows.Count -eq 28 -and $db.isActive -and $db.games -eq 413) 'Development coverage'
Assert ($review.checkpoints.Count -eq 84 -and
    @($review.checkpoints | Where-Object differenceIncludingPending -ne 0).Count -eq 0) 'Published win checkpoints'
$games=Import-Csv -LiteralPath (Join-Path $Directory RotatingPairsIndividualGames.csv)
Assert ($games.Count -eq 420 -and @($games | Where-Object {$_.VerifiedWinningPairs -and $_.VerifiedLosingPairs}).Count -eq 415 -and
    @($games | Where-Object StageGame -eq 'True').Count -eq 413) 'Game level wins, losses and score coverage'
$expected=@{'3/6/1'='21-10';'3/6/5'='21-10';'5/2/6'='21-16';'9/5/6'='17-21';'5/7/3'='21-20';'9/2/6'='21-19';'9/6/1'='21-6'}
Assert ($review.evidence.Count -eq $expected.Count) 'Unexpected review count'
foreach($g in $review.evidence){
    Assert ($g.solutions -eq 1 -and $g.approval -eq 'Pending organizer approval' -and
        $expected["$($g.week)/$($g.column)/$($g.game)"] -eq "$($g.proposedLeft)-$($g.proposedRight)") 'Incorrect proposal'
    $week=$season.Weeks | Where-Object Date -ceq $g.date
    $court=$week.Courts | Where-Object Number -eq $g.column
    Assert ($null -eq $court.Games[$g.game-1]) 'Unapproved game saved'
}
foreach($row in $review.rows){
    $record=$db.standings | Where-Object name -ceq $row.pair
    $nov=$record.history | Where-Object date -ceq '2026-11-18'
    Assert ($nov.games -eq 6 -and $nov.gamePoints -eq $nov.points -and !$nov.outcomeSource -and !$nov.pointsSource -and $nov.wins+$nov.losses -eq 6) 'Aggregate created detail or lost a verified record'
    Assert ($row.verifiedGameWins+$row.aggregateWinsWithoutGameDetail -eq $record.wins -and
        $row.verifiedLosses+$row.aggregateLosses -eq $record.losses -and
        $row.officialSeasonWins -eq $record.wins+$row.reconstructedWinsPendingApproval -and
        $row.officialSeasonPoints -eq $record.points -and $row.remainingUnresolvedWins -eq 0 -and
        $row.totalGamesAccountedFor -eq $record.wins+$record.losses -and $row.gamesIncludingPending -eq 60) "Pair reconciliation: $($row.pair)"
}
foreach($entry in @{verifiedGameWins=830;verifiedLosses=830;aggregateWinsWithoutGameDetail=0;aggregateLosses=0;
    reconstructedWinsPendingApproval=10;reconstructedLossesPendingApproval=10;officialSeasonWins=840}.GetEnumerator()){
    Assert ((& $sum $review.rows $entry.Key) -eq $entry.Value) "Season total: $($entry.Key)"
}
foreach($w in @('2026-09-30','2026-10-14')){
    $week=$season.Weeks | Where-Object Date -ceq $w
    Assert (@(($week.Courts | Where-Object Number -eq 4).Games | Where-Object {$_}).Count -eq 6) 'Time discrepancy withheld games'
}
# Two missing scores from the same rotation can have multiple point-preserving solutions.
# Re-run the file-only tool against private copies, never against Development.
$temp=Join-Path ([IO.Path]::GetTempPath()) ('RP-Win-Proof-'+[guid]::NewGuid())
[IO.Directory]::CreateDirectory($temp) | Out-Null
try{
    foreach($name in 'calendar.json','official-pairs.json','published-assignments.json','RotatingPairsNovember18CourtScores.csv'){
        Copy-Item -LiteralPath (Join-Path $Directory $name) -Destination $temp
    }
    $sheets=ReadJson score-transcription.json
    $sheet=$sheets | Where-Object { $_.candidateWeek -eq 1 -and $_.pairOrder -contains 1 }
    $sheet.scores[0]=@($null,$null); $sheet.scores[1]=@($null,$null)
    $sheets | ConvertTo-Json -Depth 8 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $temp 'score-transcription.json')
    & dotnet run --no-build -c Release --project (Join-Path $PSScriptRoot ScoreSheetReview.csproj) -- $temp | Out-Null
    if($LASTEXITCODE){throw 'File-only ambiguity test failed'}
    $trial=Get-Content -Raw -LiteralPath (Join-Path $temp 'historical-outcomes.json') | ConvertFrom-Json
    $unknown=@($trial.evidence | Where-Object {$_.week -eq 1 -and $_.column -eq 4})
    Assert ($unknown.Count -eq 2 -and @($unknown | Where-Object {$_.solutions -gt 1 -and $null -eq $_.proposedLeft -and
        $_.classification -eq 'Ambiguous, Needs Review'}).Count -eq 2) 'Ambiguous scores were finalized'
} finally {
    $full=[IO.Path]::GetFullPath($temp)
    if([IO.Path]::GetDirectoryName($full) -eq [IO.Path]::GetTempPath().TrimEnd('\') -and [IO.Path]::GetFileName($full) -match '^RP-Win-Proof-[a-f0-9-]{36}$'){
        Remove-Item -LiteralPath $full -Recurse -Force
    }
}
'Passed all 28 pair records, all 84 checkpoints, seven pending scores, 12 time-disputed games, aggregate participation, idempotent credits and ambiguous alternatives.'

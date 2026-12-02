param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
function Rows($name){Import-Csv -LiteralPath (Join-Path $Directory $name)}
function Json($name){Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $Directory $name) | ConvertFrom-Json}
function Table($rows,$columns){($rows | Select-Object $columns | ConvertTo-Html -As Table -Fragment) -join [Environment]::NewLine}
$dates=@(Rows RotatingPairsDateVerification.csv)
$games=@(Rows RotatingPairsIndividualGames.csv)
$weekly=@(Rows RotatingPairsReconciliation.csv)
$seasons=@(Rows RotatingPairsSeasonComparison.csv)
$issues=@(Rows RotatingPairsImportIssues.csv)
$events=@(Rows RotatingPairsEvents.csv)
$dev=Json development-readback.json
$prod=Json production-readonly.json
$counts=foreach($event in $events){
    $day=$event.date;$cards=@($dates|Where-Object ScheduledDate -ceq $day);$detail=@($games|Where-Object Date -ceq $day)
    $schedule=@(Rows RotatingPairsFullSchedule.csv | Where-Object Date -ceq $day)
    $weekRows=@($weekly|Where-Object Date -ceq $day)
    [pscustomobject]@{Date=$day;Round=$event.purpose;Assignments=$schedule.Count;Pairs=@($schedule | ForEach-Object {$_.PairA;$_.PairB;$_.PairC;$_.PairD} | Sort-Object -Unique).Count;
        Sheets=$cards.Count;CompleteNumericGames=@($detail|Where-Object {$_.ScoreA -ne '' -and $_.ScoreB -ne ''}).Count;
        VerifiedGames=@($detail|Where-Object StageGame -eq 'True').Count;
        PointDifferences=@($weekRows|Where-Object Comparison -eq 'DIFFERENCE').Count;
        OfficialPairWeeks=@($weekRows|Where-Object ProposedSource -like 'Official*').Count}
}
$counts | Export-Csv -Encoding UTF8 -NoTypeInformation -LiteralPath (Join-Path $Directory RotatingPairsCoverage.csv)
$approved=@($games|Where-Object StageGame -eq 'True')
if($approved.Count -ne $dev.games -or $dev.weeklyAggregates -ne @($weekly|Where-Object ProposedSource -like 'Official*').Count){throw 'Development disagrees with review files.'}
foreach($s in $seasons){
    $r=@($dev.standings|Where-Object name -ceq $s.Pair)
    if($r.Count -ne 1 -or $r[0].division -cne $s.Division -or $r[0].points -ne [int]$s.OfficialPoints -or
        $r[0].wins -ne [int]$s.VerifiedDetailedWins -or $r[0].games -ne [int]$s.VerifiedDetailedGames){throw "Standings disagreement for $($s.Pair)"}
}
$dry=[pscustomobject]@{
    Target="$($prod.Server)/$($prod.Database)";CheckedUtc=$prod.CheckedUtc;Stage='Read-only preview';Readiness='Blocked pending organizer approval, identity decisions and a separate deployment';
    League='Rotating Pairs Co Ed Wallyball Fall 2026';Active=$true;SeasonStart='2026-09-16';PlayoffEvent='2026-12-09';
    ProposedNewPairs=28;Gold=12;Silver=16;ProposedExistingPlayerLinks=@($prod.ConfirmedPlayerIds);ApprovedNewPlayers=@($prod.ApprovedNewIdentities);
    PositionsByStatus=$prod.PositionsByStatus;ExistingLeagueCandidates=$prod.PotentialExistingLeagues;
    SourceCourtAssignments=$dev.assignments;ScoredDetail=$dev.games;HeldGameSlots=$games.Count-$dev.games;
    OfficialWeeklyCredits=$dev.weeklyAggregates;ProposedHistoricalAdjustments=0;Migration021Present=$prod.Migration021Available;
    ExpectedStandings='RotatingPairsSeasonComparison.csv';IdentityEvidence='RotatingPairsIdentityReview.csv';UnresolvedEvidence='RotatingPairsImportIssues.csv';
    RecordEffects='One new active league, settings and append-only season history. Reviewed links would add league memberships to approved existing players. Personal attendance has no source proof.';
    Backup='On separate production authorization, verify IIS application backup and a full copy-only SQL backup with checksum and RESTORE VERIFYONLY. Capture pre-import IDs, counts and score checksums.';
    Rollback='Use a transaction for the new league and import revision. A failed transaction rolls back in full. After commit, isolate the imported league, inspect later activity, and use an authorized compensating revision or scoped rollback of the recorded batch. Protect unrelated production writes. Test full restore in isolation before any disaster recovery decision.'
}
$dry | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsProductionDryRun.json)
$dateTable=Table ($dates|Where-Object DateFinding -like 'Template*') @('SourceId','Strip','PrintedDate','BatchPrintedDate','ScheduledDate','ScheduleColumn','PrintedOrder')
$coverageTable=Table $counts @('Date','Round','Assignments','Pairs','Sheets','CompleteNumericGames','VerifiedGames','PointDifferences','OfficialPairWeeks')
$seasonTable=Table $seasons @('Division','Pair','OfficialPoints','ProposedTotal','PointDifference','OfficialCumulativeWins','VerifiedDetailedWins','VerifiedDetailedGames')
$issueTable=Table $issues @('Kind','Key','Detail','Source')
$identityTable=Table $prod.PositionsByStatus @('Name','Count')
$sourceFiles=@('RotatingPairsDateVerification.csv','RotatingPairsScoreSheetInventory.csv','RotatingPairsCoverage.csv','RotatingPairsImportIssues.csv',
    'RotatingPairsWeeklyResults.csv','RotatingPairsReconciliation.csv','RotatingPairsSeasonComparison.csv','RotatingPairsHistoricalAggregates.csv',
    'RotatingPairsRoster.csv','RotatingPairsIdentityReview.csv','RotatingPairsFullSchedule.csv','RotatingPairsIndividualGames.csv','RotatingPairsEvents.csv',
    'RotatingPairsCourtScores.csv','RotatingPairsOfficialPoints.csv','RotatingPairsAdditionalSchedule.csv','source-manifest.csv','RotatingPairsProductionDryRun.json',
    'development-readback.json','DevelopmentVerification.txt','development-before.txt','development-after.txt')
$links=($sourceFiles|ForEach-Object {"<li><a href='$_'>$_</a></li>"}) -join [Environment]::NewLine
$cropDir=Join-Path $Directory 'score-review-crops'
$crops=if(Test-Path -LiteralPath $cropDir){(Get-ChildItem -LiteralPath $cropDir -Filter '*.png' | ForEach-Object {"<a href='score-review-crops/$($_.Name)'>$($_.BaseName)</a>"}) -join ' &middot; '}
@"
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Fall 2026 Rotating Pairs import review</title>
<style>body{font:16px/1.5 system-ui;color:#18283b;background:#f5f7f9;margin:0}main{max-width:1100px;margin:auto;padding:1rem}section,header{background:white;padding:1rem 1.3rem;margin-bottom:1rem;border:1px solid #c8d2db;border-radius:8px;overflow:auto}h1,h2{line-height:1.2}table{border-collapse:collapse;width:100%;font-size:.92rem}td,th{border:1px solid #cbd4db;text-align:left;padding:.36rem .5rem}th{background:#edf2f5}a{color:#19538b}summary{cursor:pointer;font-weight:650}li{margin:.2rem 0}</style>
<main><header><h1>Fall 2026 Rotating Pairs import review</h1>
<p>Active Development league $($dev.leagueId), revision $($dev.revision). All 280 credited weekly point totals agree with the published standings. Production identity links and historical score exceptions require organizer review.</p></header>
<section><h2>Score sheet dates and coverage</h2><p>The nine original court photographs contain 63 separate score sheets. Each photographed set of four permanent pairs was compared with all 77 dated assignments in the separately supplied schedule transcription, <a href="originals/06_SCHEDULE.csv">06_SCHEDULE.csv</a>. All 63 matches were unique. The original schedule file is preserved with its SHA-256 checksum. The score sheet retains its own ordering for the rotations. Schedule columns identify published assignments. Physical court numbers are unconfirmed.</p>
<p>Each scheduled date through December 2 has seven assignments and 28 distinct pairs. December 9 is a playoff event with zero assignments. Missing photographs for November 18 leave 42 games without detailed evidence.</p>
$coverageTable
<h3>Corrected templates</h3><p>All seven groups in the second October 7 batch match October 14. All seven groups in the second October 28 batch match November 4. Blank printed-date cells indicate a concealed or illegible date on the individual strip. Batch labels and individual readings are preserved separately. The original schedule screenshot is outside the source manifest. Verification uses the supplied published-schedule transcription and the source photographs.</p>$dateTable
<p><a href="RotatingPairsDateVerification.csv">Every score sheet and its matched assignment</a></p></section>
<section><h2>Detailed scores and official points</h2><p>378 source game slots contain 377 numeric results. Of those, 374 meet the ordinary scoring rule. Development includes $($dev.games) corroborated games. Two assignments with conflicting times account for 12 held games. September 16 assignment 4 has a unique date and an unknown scheduled time; its six verified games are included. Four other games have invalid or absent scores and three more have ambiguous handwritten cells. All original transcribed values are in the individual game file.</p>
<p>243 pair-weeks agree on raw transcribed points, nine differ and 28 have official points only. The $($dev.weeklyAggregates) official weekly credits each replace the corresponding detailed point subtotal. Win counts and per-game averages include only verified detailed games. Complete season win differences are unknown. Ties on points with incomplete win coverage remain provisional.</p>
<p>Mark/Danielle&rsquo;s ten weeks total 1,061. The first nine weeks sum to 973 and November 18 contributes 88 official points. No adjustment was needed.</p>
<details><summary>All 28 season comparisons</summary>$seasonTable</details></section>
<section><h2>Organizer decisions</h2><p>Confirm the missing or conflicting time for September 16 assignment 4, September 30 assignment 4 and October 14 assignment 4. Review the score cells below and supply November 18 scorecards when available. The November 11 assignment 5 final game has two empty cells. An authorized exceptional outcome needs its own evidence.</p>
<p>$crops</p>$issueTable</section>
<section><h2>Player identities</h2>$identityTable<p>Production yielded no confirmed source positions. Repeated first names and plausible aliases can identify candidates for review. Supply full names or confirmed Player IDs for the 56 roster positions, including shared identities and any approved exceptions. Unmatched positions still require identity review before anyone creates a record. Individual Profiles currently receive zero attendance or personal game credits.</p>
<p><a href="RotatingPairsIdentityReview.csv">Candidate names, IDs and evidence</a> &middot; <a href="RotatingPairsRoster.csv">Pair roster preview</a></p></section>
<section><h2>Production readiness</h2><p>Read-only target $($dry.Target). Migration 021 revision table present at the time of the read-only check: $($prod.Migration021Available). The candidate league list and identifiers are in the dry run. A separate deployment and production backup are required before approval. The package proposes one active season and zero new player accounts or historical adjustments.</p><p><a href="RotatingPairsProductionDryRun.json">Production preview and rollback plan</a></p></section>
<section><details><summary>Source files and deliverables</summary><ul>$links</ul></details></section></main></html>
"@ | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory 'ImportReview.html')

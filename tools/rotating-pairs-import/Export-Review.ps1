param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
function Rows($name){Import-Csv -LiteralPath (Join-Path $Directory $name)}
function Json($name){Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $Directory $name) | ConvertFrom-Json}
function Table($rows,$columns){($rows | Select-Object $columns | ConvertTo-Html -As Table -Fragment) -join [Environment]::NewLine}
$dates=@(Rows RotatingPairsDateVerification.csv)
$games=@(Rows RotatingPairsIndividualGames.csv)
$weekly=@(Rows RotatingPairsReconciliation.csv)
$seasons=@(Rows RotatingPairsSeasonComparison.csv)
$wins=@(Rows RotatingPairsWinLossReview.csv)
$proposals=@(Rows RotatingPairsScoreReconstructions.csv)
$issues=@(Rows RotatingPairsImportIssues.csv)
$events=@(Rows RotatingPairsEvents.csv)
$dev=Json development-readback.json
$prod=Json production-readonly.json
$view=Json development-view.json
$linksByPosition=@(Rows RotatingPairsLinkedIdentities.csv)
$sharedDates=foreach($member in @($linksByPosition | Group-Object DevelopmentPlayerId | Where-Object Count -gt 1)){
    $pairNames=@($member.Group.SourcePair)
    foreach($week in $view.season.weeks){
        $bookings=@(foreach($court in $week.courts){
            foreach($seat in $court.seats | Where-Object {$pairNames -ccontains $_.name}){
                [pscustomobject]@{Pair=$seat.name;Time=$court.slot;Assignment=$court.number}
            }
        })
        if($bookings.Count -lt 2){continue}
        $duration=if($week.sessionMinutes){$week.sessionMinutes}elseif($view.season.settings.sessionMinutes){$view.season.settings.sessionMinutes}else{90}
        for($i=0;$i -lt $bookings.Count-1;$i++){for($j=$i+1;$j -lt $bookings.Count;$j++){
            $a=$bookings[$i];$b=$bookings[$j]
            $status=if(!$a.Time -or !$b.Time){'Time unconfirmed'}
                elseif([Math]::Abs(([TimeSpan]::Parse($a.Time)-[TimeSpan]::Parse($b.Time)).TotalMinutes) -lt $duration){'Overlapping'}
                else{'Separate sessions'}
            [pscustomobject]@{Player=$member.Group[0].CandidateFullName;DevelopmentPlayerId=$member.Name;Date=$week.date;Pair1=$a.Pair;Assignment1=$a.Assignment;Time1=$a.Time;Pair2=$b.Pair;Assignment2=$b.Assignment;Time2=$b.Time;DurationMinutes=$duration;Review=$status}
        }}
    }
}
$sharedDates | Export-Csv -Encoding UTF8 -NoTypeInformation -LiteralPath (Join-Path $Directory RotatingPairsSharedPlayerSchedule.csv)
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
    $win=$wins | Where-Object pair -ceq $s.Pair
    if($r.Count -ne 1 -or $r[0].division -cne $s.Division -or $r[0].points -ne [int]$s.OfficialPoints -or
        $r[0].wins -ne ([int]$win.verifiedGameWins+[int]$win.aggregateWinsWithoutGameDetail) -or
        $r[0].losses -ne ([int]$win.verifiedLosses+[int]$win.aggregateLosses) -or $r[0].games -ne [int]$s.VerifiedDetailedGames){throw "Standings disagreement for $($s.Pair)"}
}
$dry=[pscustomobject]@{
    Target="$($prod.Server)/$($prod.Database)";CheckedUtc=$prod.CheckedUtc;Stage='Read-only preview';Readiness='Blocked pending organizer approval, identity decisions and a separate deployment';
    League='Rotating Pairs Co Ed Wallyball Fall 2026';Active=$true;SeasonStart='2026-09-16';PlayoffEvent='2026-12-09';
    ProposedNewPairs=28;Gold=12;Silver=16;ProposedExistingPlayerLinks=@($prod.ConfirmedPlayerIds);ApprovedNewPlayers=@($prod.ApprovedNewIdentities);
    PositionsByStatus=$prod.PositionsByStatus;ExistingLeagueCandidates=$prod.PotentialExistingLeagues;
    SourceCourtAssignments=$dev.sourceAssignments;ScoredDetail=$dev.games;HeldGameSlots=$games.Count-$dev.games;
    OfficialWeeklyCredits=$dev.weeklyAggregates;ProposedHistoricalAdjustments=0;Migration021Present=$prod.Migration021Available;
    ProjectedWinReview='RotatingPairsWinLossReview.csv';PendingHistoricalGameScores=$proposals.Count;
    ExpectedStandings='RotatingPairsSeasonComparison.csv';IdentityEvidence='RotatingPairsIdentityReview.csv';UnresolvedEvidence='RotatingPairsImportIssues.csv';
    RecordEffects='One new active league, settings and append-only season history. Reviewed links would add league memberships to approved existing players. Personal attendance has no source proof.';
    Backup='On separate production authorization, verify IIS application backup and a full copy-only SQL backup with checksum and RESTORE VERIFYONLY. Capture pre-import IDs, counts and score checksums.';
    Rollback='Use a transaction for the new league and import revision. A failed transaction rolls back in full. After commit, isolate the imported league, inspect later activity, and use an authorized compensating revision or scoped rollback of the recorded batch. Protect unrelated production writes. Test full restore in isolation before any disaster recovery decision.'
}
$dry | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory RotatingPairsProductionDryRun.json)
$dateTable=Table ($dates|Where-Object DateFinding -like 'Template*') @('SourceId','Strip','PrintedDate','BatchPrintedDate','ScheduledDate','ScheduleColumn','PrintedOrder')
$coverageTable=Table $counts @('Date','Round','Assignments','Pairs','Sheets','CompleteNumericGames','VerifiedGames','PointDifferences','OfficialPairWeeks')
$tableRows=foreach($w in $wins){
    [pscustomobject][ordered]@{'Division'=$w.division;'Permanent pair'=$w.pair;'Official points'=$w.officialSeasonPoints;
        'Credited points'=$w.calculatedSeasonPoints;'Official wins'=$w.officialSeasonWins;'Sheet wins'=$w.verifiedGameWins;
        'Wins pending'=$w.reconstructedWinsPendingApproval;'Nov 18 game wins'=$w.week10DetailedWins;
        'Unexplained wins'=$w.remainingUnresolvedWins;'Sheet losses'=$w.verifiedLosses;'Losses pending'=$w.reconstructedLossesPendingApproval;
        'Nov 18 game losses'=$w.week10DetailedLosses;'Games accounted for'=$w.totalGamesAccountedFor}
}
$seasonTable=($tableRows | ConvertTo-Html -As Table -Fragment) -join [Environment]::NewLine
$proposalTable=Table $proposals @('Date','ScheduleColumn','Game','SideA','SideB','TranscriptA','TranscriptB','ProposedA','ProposedB','VerifiedWinnerOnSheet','ScoreApproval')
function SumColumn($field){($wins | Measure-Object -Property $field -Sum).Sum}
$issueTable=Table $issues @('Kind','Key','Detail','Source')
$identityTable=Table $prod.PositionsByStatus @('Name','Count')
$sourceFiles=@('RotatingPairsSharedPlayerSchedule.csv','shared-roster-current-backup.txt','shared-before.txt','DevelopmentVerification.txt','RotatingPairsNovember18CourtScores.csv','RotatingPairsLinkedIdentities.csv','RotatingPairsOrganizerQuestions.csv','nov18-backup.txt','verified-after-links.txt','RotatingPairsProfileVerification.json','RotatingPairsWinLossReview.csv','RotatingPairsScoreReconstructions.csv','RotatingPairsWinCheckpoints.csv','RotatingPairsCheckpointCorrections.csv','historical-outcomes.json','RotatingPairsDateVerification.csv','RotatingPairsScoreSheetInventory.csv','RotatingPairsCoverage.csv','RotatingPairsImportIssues.csv',
    'RotatingPairsWeeklyResults.csv','RotatingPairsReconciliation.csv','RotatingPairsSeasonComparison.csv','RotatingPairsHistoricalAggregates.csv',
    'RotatingPairsRoster.csv','RotatingPairsIdentityReview.csv','RotatingPairsFullSchedule.csv','RotatingPairsIndividualGames.csv','RotatingPairsEvents.csv',
    'RotatingPairsCourtScores.csv','RotatingPairsOfficialPoints.csv','RotatingPairsAdditionalSchedule.csv','source-manifest.csv','RotatingPairsProductionDryRun.json',
    'development-readback.json','nov18-before.txt','nov18-after.txt')
$links=($sourceFiles|ForEach-Object {"<li><a href='$_'>$_</a></li>"}) -join [Environment]::NewLine
$cropDir=Join-Path $Directory 'score-review-crops'
$crops=if(Test-Path -LiteralPath $cropDir){(Get-ChildItem -LiteralPath $cropDir -Filter '*.png' | ForEach-Object {"<a href='score-review-crops/$($_.Name)'>$($_.BaseName)</a>"}) -join ' &middot; '}
@"
<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Fall 2026 Rotating Pairs import review</title>
<style>body{font:16px/1.5 system-ui;color:#18283b;background:#f5f7f9;margin:0}main{max-width:1100px;margin:auto;padding:1rem}section,header{background:white;padding:1rem 1.3rem;margin-bottom:1rem;border:1px solid #c8d2db;border-radius:8px;overflow:auto}h1,h2{line-height:1.2}table{border-collapse:collapse;width:100%;font-size:.92rem}td,th{border:1px solid #cbd4db;text-align:left;padding:.36rem .5rem}th{background:#edf2f5}a{color:#19538b}summary{cursor:pointer;font-weight:650}li{margin:.2rem 0}</style>
<main><header><h1>Fall 2026 Rotating Pairs import review</h1>
<p><a href='#wins'>All 28 pair records and pending scores</a> &middot; <a href='RotatingPairsWinLossReview.csv'>Download pair records</a></p><p>Active Development league $($dev.leagueId), revision $($dev.revision). All 280 credited weekly point totals agree with the published standings. Production identity links and historical score exceptions require organizer review.</p></header>
<section><h2>Score sheet dates and coverage</h2><p>The nine original court photographs contain 63 separate score sheets. Each photographed set of four permanent pairs was compared with all 77 dated assignments in the separately supplied schedule transcription, <a href="originals/06_SCHEDULE.csv">06_SCHEDULE.csv</a>. All 63 photographed groups and all seven November 18 transcribed groups matched uniquely. The original schedule file is preserved with its SHA-256 checksum. The score sheet retains its own ordering for the rotations. Schedule columns identify published assignments. Physical court numbers are unconfirmed.</p>
<p>Each scheduled date through December 2 has seven assignments and 28 distinct pairs. The December 9 source contains a playoff event without confirmed assignments. The organizer&rsquo;s subsequent Development draft is preserved. The seven additional scorecards printed November 11 match November 18. Their 42 games are preserved in the organizer-supplied CSV. The local archive contains the transcription for that batch.</p>
$coverageTable
<h3>Corrected templates</h3><p>All seven groups in the second October 7 batch match October 14. All seven groups in the second October 28 batch match November 4. Blank printed-date cells indicate a concealed or illegible date on the individual strip. Batch labels and individual readings are preserved separately. The original schedule screenshot is outside the source manifest. Verification uses the supplied published-schedule transcription and the source photographs.</p>$dateTable
<p><a href="RotatingPairsDateVerification.csv">Every score sheet and its matched assignment</a></p></section>
<section><h2>Detailed scores and official points</h2><p>420 source game slots contain 419 numeric results. Of those, 416 meet the ordinary scoring rule. Development includes $($dev.games) corroborated games. The 12 games on the two sheets with disputed playing times are included. Each four-pair assignment has a unique date. September 16 assignment 4 has a unique date and an unknown scheduled time; its six verified games are included. Seven exact scores await approval. Two of those sheets establish a winner independently of the overwritten losing score. All original transcribed values are in the individual game file.</p>
<p>271 pair-weeks agree on raw transcribed points and nine differ. The $($dev.weeklyAggregates) official weekly credits each replace the corresponding detailed point subtotal. Per-game averages use detailed scores. The weekly record overrides its detailed subtotal exactly once where a whole-week record is established. Ties with incomplete outcome coverage remain provisional.</p>
<p>Mark/Danielle&rsquo;s ten weeks total 1,061. The first nine weeks sum to 973 and November 18 contributes 88 official points. No adjustment was needed.</p>
<h3>Win and loss reconciliation</h3><p>The season has $(SumColumn officialSeasonWins) official pair wins. $(SumColumn verifiedGameWins) wins and $(SumColumn verifiedLosses) losses are verified on game sheets, including two games with legible winners and unresolved losing scores. The November 18 games contribute 84 wins and 84 losses. All 28 weekly aggregates for that date were superseded in revision 6. Another $(SumColumn reconstructedWinsPendingApproval) wins and $(SumColumn reconstructedLossesPendingApproval) losses require approval. The remaining unexplained win difference is $(SumColumn remainingUnresolvedWins).</p>
<p>November 18 has seven published four-pair assignments. The 42 games produce 2,970 pair points and reproduce all 28 prior weekly records. Revision 5 retains the original aggregate evidence. Historical personal attendance remains unknown.</p>
<p>Games accounted for includes verified game outcomes, including six detailed games per pair on November 18. The five outcomes awaiting approval are excluded. The seven exact scores below are all pending. A readable winner counts only once. The all-pairs table separates published points from credited points, which include official weekly credits where necessary.</p>
<details id='wins' open><summary>All 28 season comparisons</summary>$seasonTable</details>
<h3>Scores awaiting organizer approval</h3>$proposalTable
<p>Each proposal is the only ordinary score solution that reproduces all four pair totals with the verified games held fixed. Original readings, residuals by pair and links to the source crops are in the reconstruction CSV. The November 11 blank cells remain blank in the saved game. The original Week 4 standings image records 12 wins for Flori/Lisa. The earlier checkpoint transcription read 10. All Week 4 and Week 6 win checkpoints reconcile when the proposed outcomes are included.</p></section>
<section><h2>Organizer decisions</h2><p>Confirm the missing or conflicting time for September 16 assignment 4, September 30 assignment 4 and October 14 assignment 4. Review the seven score cells below. The November 11 assignment 5 final game has two empty cells. An authorized exceptional outcome needs its own evidence.</p>
<p>$crops</p>$issueTable</section>
<section><h2>Player identities</h2>$identityTable<p>The $($linksByPosition.Count) linked positions represent $(@($linksByPosition.DevelopmentPlayerId | Sort-Object -Unique).Count) existing players. They include organizer-confirmed Terry Schneff and Crissey Walton on both Brett/Crissey and Todd/Crissey. <a href='RotatingPairsSharedPlayerSchedule.csv'>Check the two playing times on each scheduled date</a>. See <a href='RotatingPairsLinkedIdentities.csv'>linked members and environment-specific IDs</a>. For the remaining positions, <a href='RotatingPairsOrganizerQuestions.csv'>review the candidates and questions</a>. Individual Profiles currently receive zero attendance or personal game credits.</p>
<p><a href="RotatingPairsIdentityReview.csv">Candidate names, IDs and evidence</a> &middot; <a href="RotatingPairsRoster.csv">Pair roster preview</a></p></section>
<section><h2>Production readiness</h2><p>Read-only target $($dry.Target). Migration 021 revision table present at the time of the read-only check: $($prod.Migration021Available). The candidate league list and identifiers are in the dry run. A separate deployment and production backup are required before approval. The package proposes one active season and zero new player accounts or historical adjustments.</p><p><a href="RotatingPairsProductionDryRun.json">Production preview and rollback plan</a></p></section>
<section><details><summary>Source files and deliverables</summary><ul>$links</ul></details></section></main></html>
"@ | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory 'ImportReview.html')

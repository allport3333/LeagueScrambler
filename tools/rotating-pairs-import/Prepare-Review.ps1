param([Parameter(Mandatory)][string]$Directory, [string]$DevelopmentBackup, [int]$DebugProcessId, [string]$ReleaseVerifiedAssignment)
$ErrorActionPreference='Stop'
$Directory=(Resolve-Path -LiteralPath $Directory).Path
function ReadRows($name) { Import-Csv -LiteralPath (Join-Path $Directory $name) }
function ReadJson($name) { $items=Get-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory $name) -Raw | ConvertFrom-Json; foreach($item in $items){$item} }
function SaveRows($name,$rows) { $rows | Export-Csv -NoTypeInformation -Encoding UTF8 -LiteralPath (Join-Path $Directory $name) }
function Check($condition,$message) { if(!$condition){throw $message} }
$official=@(ReadRows RotatingPairsOfficialPoints.csv)
$detailed=@(ReadRows RotatingPairsCourtScores.csv)
$additional=@(ReadRows RotatingPairsAdditionalSchedule.csv)
$calendar=@(ReadJson calendar.json)
$photoPairs=@(ReadJson official-pairs.json)
$manifest=@(ReadRows source-manifest.csv)
foreach($file in $manifest){
    $path=Join-Path (Join-Path $Directory originals) $file.OriginalFile
    Check ((Get-FileHash -LiteralPath $path).Hash -ceq $file.SHA256) "Original checksum mismatch: $($file.OriginalFile)"
}
Check ($official.Count -eq 28 -and $detailed.Count -eq 63 -and $additional.Count -eq 14) 'Unexpected source row counts.'
$supplement='RotatingPairsNovember18CourtScores.csv'
$supplementHash=(Get-FileHash -LiteralPath (Join-Path $Directory $supplement)).Hash
$names=@{};$ids=@{}
foreach($p in $photoPairs){ $names.Add([int]$p.key,$p.label);$ids.Add($p.label,[int]$p.key) }
foreach($p in $official){
    $source=@($photoPairs | Where-Object label -ceq $p.pair)
    Check ($source.Count -eq 1 -and $source[0].division -ceq $p.division) "Unknown or conflicting pair: $($p.pair)"
    $total=0
    foreach($i in 1..10){$v=$p."week$i";Check ($v -match '^\d+$' -and [int]$v -eq $source[0].weeklyPoints[$i-1]) "Check official week $i for $($p.pair)";$total += [int]$v }
    foreach($checkpoint in $source[0].checkpoints){
        $sum=0;foreach($i in 1..$checkpoint.week){$sum += [int]$p."week$i"}
        Check ($sum -eq $checkpoint.points) "Checkpoint mismatch: $($p.pair)"
    }
    Check ($total -eq $p.official_season_points -and $source[0].checkpoints[-1].wins -eq $p.official_season_wins) "Season mismatch: $($p.pair)"
}
$schedule=foreach($r in $detailed){
    [pscustomobject]@{Week=[int]$r.Week;Date=$r.Date;RoundType=$calendar[[int]$r.Week-1].purpose;ScheduleColumn=[int]$r.ScheduleColumn;Time=$r.ScheduleTime;
        PairA=$r.PairA;PairB=$r.PairB;PairC=$r.PairC;PairD=$r.PairD;Status='HISTORICAL';Source='RotatingPairsCourtScores.csv'}
}
$schedule+=foreach($r in $additional){
    [pscustomobject]@{Week=[int]$r.week;Date=$r.date;RoundType=$r.round_type;ScheduleColumn=[int]$r.schedule_column;Time=$r.time;
        PairA=$r.pair1;PairB=$r.pair2;PairC=$r.pair3;PairD=$r.pair4;Status=$r.status;Source='RotatingPairsAdditionalSchedule.csv'}
}
foreach($w in 1..11){
    $rows=@($schedule | Where-Object Week -eq $w)
    Check ($rows.Count -eq 7 -and (@($rows.ScheduleColumn | Sort-Object) -join ',') -ceq '1,2,3,4,5,6,7') "Week $w columns"
    $listed=@($rows | ForEach-Object {$_.PairA;$_.PairB;$_.PairC;$_.PairD})
    Check ((Compare-Object ($listed | Sort-Object) ($official.pair | Sort-Object)).Count -eq 0) "Week $w roster mismatch"
    foreach($r in $rows){Check ($r.Date -ceq $calendar[$w-1].date -and $r.RoundType -ceq $calendar[$w-1].purpose) "Week $w date/purpose mismatch"}
}
SaveRows RotatingPairsFullSchedule.csv $schedule
SaveRows RotatingPairsEvents.csv ($calendar | Select-Object week,date,purpose,state)
# This is the supplied schedule transcription, independent of the photographic extraction.
$reference=@(ReadRows 'originals/06_SCHEDULE.csv')
Check ($reference.Count -eq 77) 'The published schedule must cover 77 assignments.'
$assignments=foreach($r in $schedule){
    $entry=@($reference | Where-Object { $_.date -ceq $r.Date -and [int]$_.source_schedule_column -eq $r.ScheduleColumn })
    Check ($entry.Count -eq 1) "The proposed date/column has no unique published assignment: $($r.Date)/$($r.ScheduleColumn)"
    $ref=$entry[0]
    $sourceOrder=@($r.PairA,$r.PairB,$r.PairC,$r.PairD)
    $scheduleOrder=@($ref.pair1,$ref.pair2,$ref.pair3,$ref.pair4)
    Check (!(Compare-Object ($sourceOrder | Sort-Object) ($scheduleOrder | Sort-Object)) -and $ref.time -ceq $r.Time -and $ref.round_type -ceq $r.RoundType) "Proposed date/group/time conflicts with published schedule: $($r.Date)/$($r.ScheduleColumn)"
    $scores=$null
    if($r.Week -le 9){
        $source=@($detailed | Where-Object { $_.Week -eq $r.Week -and $_.ScheduleColumn -eq $r.ScheduleColumn })[0]
        $scores=@(foreach($i in 1..6){$a,$b=$source."G${i}A",$source."G${i}B"
            foreach($v in @($a,$b)){Check (!$v -or $v -match '^\d+$') 'Bad numeric cell'}
            ,@($(if($a -ne ''){[int]$a}else{$null}),$(if($b -ne ''){[int]$b}else{$null}))
        })
    }
    [pscustomobject]@{source='originals/06_SCHEDULE.csv';date=$ref.date;time=if($ref.time){$ref.time}else{$null};column=[int]$ref.source_schedule_column;
        scoreOrder=@($sourceOrder | ForEach-Object {$ids[$_]});
        pairOrder=@($scheduleOrder | ForEach-Object {$ids[$_]});scores=$scores}
}
$assignments | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $Directory published-assignments.json)
& dotnet run --project (Join-Path $PSScriptRoot ScoreSheetReview.csproj) -c Release -- $Directory
if($LASTEXITCODE -ne 0){throw 'Workspace scoring review failed.'}
$courts=@(ReadJson court-review.json)
Check ($courts.Count -eq 70 -and @($courts | Where-Object {!$_.match}).Count -eq 0) 'All 70 original four-pair groups must match uniquely.'
$outcomes=ReadJson historical-outcomes.json
$winRows=@($outcomes.rows | Sort-Object Division,@{Expression='officialSeasonPoints';Descending=$true},@{Expression='officialSeasonWins';Descending=$true})
SaveRows RotatingPairsWinLossReview.csv $winRows
SaveRows RotatingPairsWinCheckpoints.csv $outcomes.checkpoints
$held=@{}
$proof=foreach($g in $outcomes.evidence){
    $held.Add("$($g.date)/$($g.column)/$($g.game)",$g)
    $needed=foreach($prop in $g.officialPointsStillToExplain.PSObject.Properties){"$($names[[int]$prop.Name]) $($prop.Value)"}
    [pscustomobject]@{Date=$g.date;ScheduleColumn=$g.column;Game=$g.game;SideA=($g.leftPairs | ForEach-Object {$names[[int]$_]}) -join ' + ';
        SideB=($g.rightPairs | ForEach-Object {$names[[int]$_]}) -join ' + ';TranscriptA=$g.transcript[0];TranscriptB=$g.transcript[1];
        PhotoA=$g.photo[0];PhotoB=$g.photo[1];ProposedA=$g.proposedLeft;ProposedB=$g.proposedRight;Status=$g.classification;
        ScoreApproval=$g.approval;VerifiedWinnerOnSheet=(@($g.outcomeOnSheet | Where-Object {$_} | ForEach-Object {$names[[int]$_]}) -join ' + ');
        UniqueCourtSolutions=$g.solutions;PointsStillNeededAcrossHeldGames=$needed -join ' | ';Source="$($g.sheet)/$($g.strip)";
        Crop="score-review-crops/W$($g.week)-C$($g.column)-G$($g.game).png";SourceNote=$g.sourceNote}
}
SaveRows RotatingPairsScoreReconstructions.csv $proof
$batchDates=@{}
foreach($batch in $courts | Group-Object source){
    $headers=@($batch.Group | ForEach-Object {$_.printedDate} | Where-Object {$_} | Sort-Object -Unique)
    if($headers.Count -eq 1){$batchDates[$batch.Name]=$headers[0]}
}
$inventory=foreach($c in $courts){
    $matched=$c.match
    [pscustomobject]@{SourceId=$c.source;PhotoStrip=if(!$c.supplemental){$c.strip};SourceRow=$c.strip;EvidenceType=if($c.supplemental){'Organizer score-sheet transcription'}else{'Archived photograph'};PrintedDate=$c.printedDate;MatchedDate=$matched.date;ScheduleColumn=$matched.column;
        PrintedTime=$c.time;ScheduledTime=$matched.time;TimeConflict=$c.timeConflict;CandidateAssignments=(($c.candidates | ForEach-Object {"$($_.date)/$($_.column)"}) -join ' | ');BatchPrintedDate=$batchDates[$c.source];Filename=if($c.supplemental){$supplement}else{($manifest | Where-Object SourceId -ceq $c.source).OriginalFile};SHA256=if($c.supplemental){$supplementHash}else{($manifest | Where-Object SourceId -ceq $c.source).SHA256};HandwrittenCourtMark=$c.courtMark;
        GroupMatch=$c.pairingStatus;CandidateCount=@($c.candidates).Count;DateCorrection=$c.proposedDateCorrection;PairOrder=($c.pairOrder | ForEach-Object {$names[[int]$_]}) -join ' | ';
        ExpectedGames=6;ReadableNormalGames=@($c.games | Where-Object status -eq 'Readable').Count;Notes=$c.note}
}
SaveRows RotatingPairsScoreSheetInventory.csv $inventory
$dateReview=foreach($c in $inventory){
    $ref=$reference | Where-Object {$_.date -ceq $c.MatchedDate -and $_.source_schedule_column -eq $c.ScheduleColumn}
    [pscustomobject]@{SourceId=$c.SourceId;Strip=$c.PhotoStrip;SourceRow=$c.SourceRow;EvidenceType=$c.EvidenceType;Filename=$c.Filename;SHA256=$c.SHA256;
        PrintedDate=$c.PrintedDate;BatchPrintedDate=$c.BatchPrintedDate;ScheduledDate=$c.MatchedDate;ScheduleColumn=$c.ScheduleColumn;
        PrintedOrder=$c.PairOrder;PublishedOrder=@($ref.pair1,$ref.pair2,$ref.pair3,$ref.pair4) -join ' | ';
        MatchCount=$c.CandidateCount;Candidates=$c.CandidateAssignments;DateFinding=if(!$ref){$c.GroupMatch}elseif($c.BatchPrintedDate -and $c.BatchPrintedDate -cne $c.MatchedDate){'Template date corrected by unique group'}else{'Unique scheduled group'};
        ScheduledTime=$c.ScheduledTime;PrintedTime=$c.PrintedTime;TimeFinding=if(!$c.ScheduledTime){'Schedule time unknown'}elseif($c.TimeConflict){'Conflicting times'}elseif(!$c.PrintedTime){'Sheet time unavailable'}else{'Times agree'};
        ScheduleSource='06_SCHEDULE.csv';ScheduleSHA256=($manifest | Where-Object OriginalFile -ceq '06_SCHEDULE.csv').SHA256}
}
SaveRows RotatingPairsDateVerification.csv $dateReview
Check (@($courts | Where-Object { !$_.match }).Count -eq 0) 'Unmatched or ambiguous four-pair group. Inspect the inventory before deriving weekly results.'
Check (@($courts | Group-Object {$_.match.date+'/'+$_.match.column} | Where-Object Count -ne 1).Count -eq 0) 'Duplicate photograph of an assignment.'
$games=foreach($c in $courts){ foreach($g in $c.games){
    $r=$schedule | Where-Object { $_.Date -ceq $c.match.date -and $_.ScheduleColumn -eq $c.match.column }
    $pending=$held["$($r.Date)/$($r.ScheduleColumn)/$($g.game)"]
    $winnerIds=@($g.winningPairs)
    $loserIds=@($g.losingPairs)
    if($pending.outcomeOnSheet){
        $winnerIds=$pending.outcomeOnSheet
        $loserIds=@($c.pairOrder | Where-Object {$_ -notin $winnerIds})
    }
    $photoConflict=!$c.supplemental -and ($g.leftScore -ne $g.photoLeft -or $g.rightScore -ne $g.photoRight)
    [pscustomobject]@{SourceKey="Fall2026/$($r.Date)/$($r.ScheduleColumn)/$($g.game)";Week=$r.Week;Date=$r.Date;ScheduleColumn=$r.ScheduleColumn;ScheduledTime=$r.Time;
        SourceId=$c.source;PhotoStrip=if(!$c.supplemental){$c.strip};SourceRow=$c.strip;EvidenceType=if($c.supplemental){'Organizer score-sheet transcription'}else{'Archived photograph'};PrintedDate=$c.printedDate;PrintedTime=$c.time;Rotation=$g.rotation;Game=$g.game;
        SideA1=$names[[int]$g.left[0]];SideA2=$names[[int]$g.left[1]];SideB1=$names[[int]$g.right[0]];SideB2=$names[[int]$g.right[1]];
        ScoreA=$g.leftScore;ScoreB=$g.rightScore;PhotoA=$g.photoLeft;PhotoB=$g.photoRight;
        VerifiedWinningPairs=($winnerIds | ForEach-Object {$names[[int]$_]}) -join ' + ';
        VerifiedLosingPairs=($loserIds | ForEach-Object {$names[[int]$_]}) -join ' + ';
        Validation=$g.status;PhotoReview=$photoConflict;StageGame=$g.verified;ScoreConfidence=if($g.verified -and $c.supplemental){'Organizer-confirmed transcription, reconciled to official totals'}elseif($g.verified){'Verified From Score Sheet'}else{$pending.classification};CourtConfidence=$c.pairingStatus;ProposedA=$pending.proposedLeft;ProposedB=$pending.proposedRight;TimeReview=($c.timeConflict -or !$r.Time)}
}}
SaveRows RotatingPairsIndividualGames.csv $games
$staged=ReadJson development-season.json
$weekly=foreach($p in $official){foreach($i in 1..10){
    $date=$calendar[$i-1].date
    $r=$schedule | Where-Object {$_.Date -ceq $date -and $p.pair -cin @($_.PairA,$_.PairB,$_.PairC,$_.PairD)}
    $c=$courts | Where-Object {$_.match.date -ceq $date -and $_.match.column -eq $r.ScheduleColumn}
    $v=if($c){$c.credits | Where-Object id -eq $ids[$p.pair]}
    $weekState=$staged.Weeks | Where-Object Date -ceq $date
    $outcome=$weekState.OfficialPoints.PSObject.Properties[[string]$ids[$p.pair]].Value.Outcomes
    $points=[int]$p."week$i"
    $difference=if($v){$v.rawPoints-$points}
    $selection=if(!$v){'Official weekly aggregate'}elseif($v.stagedGames -ne 6 -or $v.stagedPoints -ne $points){'Official weekly aggregate pending review'}else{'Detailed games'}
    $photoReview=@($games | Where-Object {$_.Date -ceq $date -and $_.ScheduleColumn -eq $r.ScheduleColumn -and $_.PhotoReview}).Count -gt 0
    [pscustomobject]@{Week=$i;Date=$date;ScheduleColumn=$r.ScheduleColumn;Pair=$p.pair;CurrentDivision=$p.division;
        TranscribedPoints=$v.rawPoints;OrdinaryGamePoints=$v.points;RecordedOrdinaryGames=$v.games;OrdinaryWins=$v.wins;OrdinaryLosses=$v.losses;
        StagedGamePoints=$v.stagedPoints;StagedGames=$v.stagedGames;StagedWins=$v.stagedWins;StagedLosses=$v.stagedLosses;OfficialWeeklyPoints=$points;Difference=$difference;ProposedSource=$selection;ProposedStandingPoints=if($selection -eq 'Detailed games'){$v.points}else{$points};
        Comparison=if(!$v){'NO GAME SHEET'}elseif($difference -ne 0){'DIFFERENCE'}else{'MATCH'};
        CreditedWins=if($outcome){$outcome.Wins}else{$v.stagedWins};CreditedLosses=if($outcome){$outcome.Losses}else{$v.stagedLosses};
        OutcomeSource=$outcome.Source;PhotoReview=$photoReview;ScheduleTimeReview=($c.timeConflict -or !$r.Time);PersonalParticipation='Unverified'}
}}
Check ($weekly.Count -eq 280) 'Expected 280 pair-weeks.'
SaveRows RotatingPairsWeeklyResults.csv $weekly
SaveRows RotatingPairsReconciliation.csv $weekly
$aggregates=@(foreach($row in $weekly | Where-Object ProposedSource -like 'Official weekly aggregate*'){
    $week=$staged.Weeks | Where-Object Date -ceq $row.Date
    $outcome=$week.OfficialPoints.PSObject.Properties[[string]$ids[$row.Pair]].Value.Outcomes
    [pscustomobject]@{Pair=$row.Pair;Week=$row.Week;Date=$row.Date;OfficialWeeklyPoints=$row.OfficialWeeklyPoints;
        WeeklyWins=$outcome.Wins;WeeklyLosses=$outcome.Losses;OutcomeSource=$outcome.Source;ProposedSource=$row.ProposedSource;
        Application='Use each verified weekly total once. Preserve underlying verified game scores.'}
})
SaveRows RotatingPairsHistoricalAggregates.csv $aggregates
$totals=foreach($p in $official){
    $data=$weekly | Where-Object Pair -ceq $p.pair
    $win=$winRows | Where-Object pair -ceq $p.pair
    [pscustomobject]@{Pair=$p.pair;Division=$p.division;OfficialPoints=$p.official_season_points;OfficialCumulativeWins=$p.official_season_wins;
        RawDetailSubtotal=($data | Measure-Object TranscribedPoints -Sum).Sum;NormalGamePoints=($data | Measure-Object OrdinaryGamePoints -Sum).Sum;
        NormalGameWins=($data | Measure-Object OrdinaryWins -Sum).Sum;NormalGames=($data | Measure-Object RecordedOrdinaryGames -Sum).Sum;
        VerifiedDetailedWins=($data | Measure-Object StagedWins -Sum).Sum;VerifiedDetailedGames=($data | Measure-Object StagedGames -Sum).Sum;ProposedTotal=($data | Measure-Object ProposedStandingPoints -Sum).Sum;PointDifference=($data | Measure-Object ProposedStandingPoints -Sum).Sum-[int]$p.official_season_points;VerifiedGameWins=$win.verifiedGameWins;WinPendingApproval=$win.reconstructedWinsPendingApproval;Week10Wins=$win.week10DetailedWins;Week10Losses=$win.week10DetailedLosses;OutstandingOfficialWins=$win.reconstructedWinsPendingApproval+$win.remainingUnresolvedWins;Ready='Needs identity approval and import review'}
}
SaveRows RotatingPairsSeasonComparison.csv $totals
$issues=@(foreach($g in $games | Where-Object {$_.Validation -ne 'Readable' -or $_.PhotoReview}){
    [pscustomobject]@{Kind='Score review';Key=$g.SourceKey;Detail="CSV $($g.ScoreA)-$($g.ScoreB); photo $($g.PhotoA)-$($g.PhotoB); $($g.Validation)";Source="$($g.SourceId) strip $($g.PhotoStrip)"}
})
$issues+=foreach($c in $inventory | Where-Object {$_.TimeConflict -or !$_.ScheduledTime}){
    [pscustomobject]@{Kind='Time confirmation';Key="$($c.MatchedDate)/$($c.ScheduleColumn)";Detail="Scheduled $($c.ScheduledTime); printed $($c.PrintedTime)";Source="$($c.SourceId) strip $($c.PhotoStrip)"}
}
$issues+=foreach($r in $weekly | Where-Object Comparison -eq 'DIFFERENCE'){
    [pscustomobject]@{Kind='Point discrepancy';Key="$($r.Date)/$($r.ScheduleColumn)/$($r.Pair)";Detail="Transcribed $($r.TranscribedPoints), official $($r.OfficialWeeklyPoints)";Source='CourtScores and OfficialPoints'}
}
$issues+=@([pscustomobject]@{Kind='Source provenance';Key='2026-11-18';Detail='Seven scorecards supplied as organizer transcriptions. The archived source for these rows is the CSV. The original image file for this batch has not been independently located.';Source=$supplement},
    [pscustomobject]@{Kind='Court identity';Key='All weeks';Detail='Schedule columns are assignment positions. Physical courts require confirmation.';Source='Organizer'},
    [pscustomobject]@{Kind='Player identities';Key='Unresolved positions';Detail='Review the candidate names and IDs in the organizer questions file for remaining positions.';Source='IdentityReview'})
SaveRows RotatingPairsImportIssues.csv $issues
$previousRoster=if(Test-Path -LiteralPath (Join-Path $Directory RotatingPairsRoster.csv)){@(ReadRows RotatingPairsRoster.csv)}
$roster=foreach($p in $official){$index=0;foreach($name in $p.pair.Split('/')){$index++;
    $previous=@($previousRoster | Where-Object {$_.Pair -ceq $p.pair -and $_.Position -eq $index -and $_.Name -ceq $name})
    Check ($previous.Count -le 1) 'Duplicate saved roster position.'
    [pscustomobject]@{Name=$name;Division=$p.division;SourcePairId=$ids[$p.pair];Pair=$p.pair;Position=$index;Season='Fall 2026';SeasonStart=$calendar[0].date;ConfirmedPlayerId=$previous.ConfirmedPlayerId;ConfirmedFullName=$previous.ConfirmedFullName;Ready=if($previous.ConfirmedPlayerId -and $previous.ConfirmedFullName){'Existing player selected'}else{'Needs confirmation'}}
}}
SaveRows RotatingPairsRoster.csv $roster
$weekly | Group-Object Comparison | Select-Object Name,Count
if($DevelopmentBackup){
    Check ($DebugProcessId -gt 0) 'Provide the verified Visual Studio Debug apphost PID.'
    $extra=@()
    if($ReleaseVerifiedAssignment){$extra+= $ReleaseVerifiedAssignment}
    & dotnet run --project (Join-Path $PSScriptRoot ScoreSheetReview.csproj) -c Release --no-build -- $Directory --stage-development $DevelopmentBackup $DebugProcessId @extra
    if($LASTEXITCODE -ne 0){throw 'Development staging or readback failed.'}
}

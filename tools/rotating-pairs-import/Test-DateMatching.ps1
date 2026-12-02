param([Parameter(Mandatory)][string]$Directory)
$ErrorActionPreference='Stop'
$testDir=Join-Path ([IO.Path]::GetTempPath()) ('RotatingPairsDateTest-'+[guid]::NewGuid())
[IO.Directory]::CreateDirectory($testDir) | Out-Null
try {
    foreach($file in 'calendar.json','official-pairs.json','score-transcription.json','RotatingPairsNovember18CourtScores.csv'){
        Copy-Item -LiteralPath (Join-Path $Directory $file) -Destination $testDir
    }
    $published=[IO.File]::ReadAllText((Resolve-Path (Join-Path $Directory 'published-assignments.json')))
    function RunCase($rows) {
        $rows | ConvertTo-Json -Depth 7 | Set-Content -Encoding UTF8 -LiteralPath (Join-Path $testDir 'published-assignments.json')
        & dotnet run --no-build --project (Join-Path $PSScriptRoot ScoreSheetReview.csproj) -c Release -- $testDir | Out-Null
        if($LASTEXITCODE){throw 'Review command failed'}
        Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $testDir 'court-review.json') | ConvertFrom-Json
    }
    $rows=ConvertFrom-Json $published
    $anchor=$rows | Where-Object { $_.date -eq '2026-10-14' -and $_.column -eq 4 }
    [array]::Reverse($anchor.pairOrder)
    $review=RunCase $rows
    $sheet=@($review | Where-Object { $_.match.date -eq '2026-10-14' -and $_.match.column -eq 4 })
    if($sheet.Count -ne 1 -or !$sheet[0].orderDiffers -or $sheet[0].scoreOrderConflict -or
        $sheet[0].printedDate -ne '2026-10-07' -or $sheet[0].games[0].left[0] -ne $anchor.scoreOrder[0]){
        throw 'Reordering the independent schedule changed the sheet date or scoring order.'
    }
    # Swap two entire groups across dates to create missing and repeated group evidence.
    $rows=ConvertFrom-Json $published
    $source=$rows | Where-Object { $_.date -eq '2026-10-14' -and $_.column -eq 4 }
    $future=@($rows | Where-Object date -eq '2026-12-02')
    # Repartition the future roster, keeping every pair and all seven assignments.
    $remaining=@($future | ForEach-Object {$_.pairOrder} | Where-Object {$_ -notin $source.pairOrder})
    $future[0].pairOrder=$source.pairOrder
    foreach($i in 1..6){$offset=4*($i-1);$future[$i].pairOrder=$remaining[$offset..($offset+3)]}
    $review=RunCase $rows
    if(@($review|Where-Object pairingStatus -eq 'Multiple scheduled groups').Count -lt 1){throw 'Ambiguous date was accepted.'}
    $rows=ConvertFrom-Json $published
    $review=RunCase @($rows | Where-Object { !($_.date -eq '2026-10-14' -and $_.column -eq 4) })
    if(@($review|Where-Object pairingStatus -eq 'No scheduled group').Count -ne 1){throw 'Missing grouping was accepted.'}
    Write-Output 'Permuted schedule order, original game order, template dates, ambiguous dates and absent groups passed.'
} finally {
    $absolute=[IO.Path]::GetFullPath($testDir)
    if([IO.Path]::GetDirectoryName($absolute) -eq [IO.Path]::GetTempPath().TrimEnd('\') -and [IO.Path]::GetFileName($absolute) -match '^RotatingPairsDateTest-[a-f0-9-]{36}$'){
        Remove-Item -LiteralPath $absolute -Recurse -Force
    }
}

param()
$ErrorActionPreference='Stop'
try {
    $identity=(& (Join-Path $PSScriptRoot 'process-identity.ps1') | ConvertFrom-Json)
    if (!$identity.visualStudioDebug -or !$identity.loopbackOnly) { throw 'Debug identity is absent.' }
    $appPid=[int]$identity.pid
    $connection=New-Object System.Data.SqlClient.SqlConnection('Server=localhost;Database=LeagueScramblerDev;Integrated Security=True;Application Name=LeagueScramblerIsolationCheck;Connect Timeout=10;')
    $connection.Open()
    $command=$connection.CreateCommand()
    $command.CommandText="SELECT COUNT(*) FROM sys.dm_exec_sessions WHERE is_user_process=1 AND database_id=DB_ID('LeagueScramblerDev') AND host_process_id=@pid AND host_name=@host;"
    [void]$command.Parameters.AddWithValue('@pid',$appPid)
    [void]$command.Parameters.AddWithValue('@host',$env:COMPUTERNAME)
    $count=[int]$command.ExecuteScalar()
    if ($count -lt 1) { throw 'No development SQL session could be correlated with the running application.' }
    @{verified=$true;pid=$appPid;database='LeagueScramblerDev';server='localhost';checkedAt=[DateTime]::UtcNow.ToString('o')} | ConvertTo-Json -Compress
} catch {
    [Console]::Error.WriteLine('Isolation not confirmed: ' + $_.Exception.Message)
    exit 1
} finally { if ($connection) { $connection.Dispose() } }

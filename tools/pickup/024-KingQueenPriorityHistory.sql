SET XACT_ABORT ON;
BEGIN TRANSACTION;
IF OBJECT_ID('dbo.KingQueenPriorityHistory','U') IS NULL
    CREATE TABLE dbo.KingQueenPriorityHistory(
        LeagueId int NOT NULL REFERENCES dbo.LeagueType(ID) ON DELETE CASCADE,
        ScrambleNumber int NOT NULL,
        Played date NOT NULL,
        Evidence nvarchar(64) NOT NULL,
        Document nvarchar(max) NOT NULL CHECK (ISJSON(Document)=1),
        PRIMARY KEY (LeagueId,ScrambleNumber)
    );

-- Only a still-matching post-save version binds the night's configuration to a particular draw.
-- Require a full one-to-one match between selected Tops, player flags and first saved seats.
-- A later save changes Version. A matching current league list alone cannot qualify.
;WITH candidates AS (
    SELECT s.LeagueId,s.ScrambleNumber,s.Date,w.Configuration
    FROM dbo.LeagueNightScramble s JOIN dbo.LeagueNightWorkflow w ON w.LeagueId=s.LeagueId
        AND w.Activity=s.Activity AND w.Date=s.Date AND w.Version=s.VersionAfterSave
    WHERE s.Activity='kq' AND ISJSON(w.Configuration)=1
      AND JSON_VALUE(w.Configuration,'$.random')='false'
      AND JSON_VALUE(w.Configuration,'$.appliedTopSource') IN ('stored','standings')
      AND COALESCE(JSON_VALUE(w.Configuration,'$.managedDirect'),'false')='false'
      AND JSON_QUERY(w.Configuration,'$.players') IS NOT NULL
      AND JSON_QUERY(w.Configuration,'$.top') IS NOT NULL
), seats AS (
    SELECT t.LeagueID,t.ScrambleNumber,t.Id TeamId,p.PlayerId,
        ROW_NUMBER() OVER(PARTITION BY t.Id ORDER BY p.Id) Position
    FROM dbo.KingQueenTeam t JOIN dbo.KingQueenPlayer p ON p.KingQueenTeamId=t.Id
    JOIN candidates c ON c.LeagueId=t.LeagueID AND c.ScrambleNumber=t.ScrambleNumber
), tops AS (
    SELECT c.LeagueId,c.ScrambleNumber,TRY_CONVERT(int,j.value) PlayerId FROM candidates c
    CROSS APPLY OPENJSON(c.Configuration,'$.top') j
), matching AS (
    SELECT c.* FROM candidates c
    WHERE EXISTS (SELECT 1 FROM tops t WHERE t.LeagueId=c.LeagueId AND t.ScrambleNumber=c.ScrambleNumber)
      AND NOT EXISTS (SELECT PlayerId FROM seats s WHERE s.LeagueID=c.LeagueId AND s.ScrambleNumber=c.ScrambleNumber
                      GROUP BY PlayerId HAVING COUNT(*)>1)
      AND NOT EXISTS (SELECT PlayerId FROM tops p WHERE p.LeagueId=c.LeagueId AND p.ScrambleNumber=c.ScrambleNumber
                      GROUP BY PlayerId HAVING COUNT(*)>1 OR PlayerId IS NULL)
      AND NOT EXISTS (
        SELECT j.id FROM OPENJSON(c.Configuration,'$.players') WITH(id int,bye bit) j WHERE j.bye=0
        EXCEPT SELECT s.PlayerId FROM seats s WHERE s.LeagueID=c.LeagueId AND s.ScrambleNumber=c.ScrambleNumber)
      AND NOT EXISTS (
        SELECT s.PlayerId FROM seats s WHERE s.LeagueID=c.LeagueId AND s.ScrambleNumber=c.ScrambleNumber
        EXCEPT SELECT j.id FROM OPENJSON(c.Configuration,'$.players') WITH(id int,bye bit) j WHERE j.bye=0)
      AND NOT EXISTS (
        SELECT t.Id FROM dbo.KingQueenTeam t LEFT JOIN seats s ON s.TeamId=t.Id AND s.Position=1
        LEFT JOIN tops p ON p.LeagueId=t.LeagueID AND p.ScrambleNumber=t.ScrambleNumber AND p.PlayerId=s.PlayerId
        WHERE t.LeagueID=c.LeagueId AND t.ScrambleNumber=c.ScrambleNumber
        AND (s.PlayerId IS NULL OR p.PlayerId IS NULL OR CONVERT(date,t.DateOfTeam)<>c.Date))
      AND NOT EXISTS (
        SELECT p.PlayerId FROM tops p WHERE p.LeagueId=c.LeagueId AND p.ScrambleNumber=c.ScrambleNumber
        EXCEPT SELECT s.PlayerId FROM seats s WHERE s.LeagueId=c.LeagueId AND s.ScrambleNumber=c.ScrambleNumber AND s.Position=1)
      AND NOT EXISTS (
        SELECT j.id FROM OPENJSON(c.Configuration,'$.players') WITH(id int, [top] bit, bye bit) j WHERE j.[top]=1 AND j.bye=0
        EXCEPT SELECT p.PlayerId FROM tops p WHERE p.LeagueId=c.LeagueId AND p.ScrambleNumber=c.ScrambleNumber)
      AND NOT EXISTS (
        SELECT p.PlayerId FROM tops p WHERE p.LeagueId=c.LeagueId AND p.ScrambleNumber=c.ScrambleNumber
        EXCEPT SELECT j.id FROM OPENJSON(c.Configuration,'$.players') WITH(id int, [top] bit, bye bit) j WHERE j.[top]=1 AND j.bye=0)
)
INSERT dbo.KingQueenPriorityHistory(LeagueId,ScrambleNumber,Played,Evidence,Document)
SELECT c.LeagueId,c.ScrambleNumber,c.Date,'Reconstructed from original order',
    (SELECT 1 version,'balanced' mode,JSON_VALUE(c.Configuration,'$.appliedTopSource') source,
        JSON_QUERY(c.Configuration,'$.top') selectedTop,JSON_QUERY(c.Configuration,'$.top') retainedTop,
        JSON_QUERY('[]') demotedTop, JSON_QUERY(c.Configuration,'$.low') selectedLow,
        JSON_QUERY((SELECT s.TeamId teamId,JSON_QUERY(CONCAT('[',STRING_AGG(CONVERT(nvarchar(max),s.PlayerId),',')
            WITHIN GROUP(ORDER BY s.Position),']')) players FROM seats s
            WHERE s.LeagueID=c.LeagueId AND s.ScrambleNumber=c.ScrambleNumber GROUP BY s.TeamId
            ORDER BY s.TeamId FOR JSON PATH)) teams FOR JSON PATH,WITHOUT_ARRAY_WRAPPER)
FROM matching c WHERE NOT EXISTS (SELECT 1 FROM dbo.KingQueenPriorityHistory h WITH (UPDLOCK,HOLDLOCK)
    WHERE h.LeagueId=c.LeagueId AND h.ScrambleNumber=c.ScrambleNumber);
COMMIT;

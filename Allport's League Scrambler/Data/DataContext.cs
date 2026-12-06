using Allport_s_League_Scrambler.Models;
using Allport_s_League_Scrambler.Pickup;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata;
using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;

namespace Allport_s_League_Scrambler.Data
{
    public class DataContext : DbContext
    {

        public DbSet<HistoricalEventClosure> HistoricalEventClosures { get; set; }
        public DbSet<HistoricalActivityClassification> HistoricalActivityClassifications { get; set; }
        public DbSet<PickupSeries> PickupSeries { get; set; }
        public DbSet<PickupSeriesPlayer> PickupSeriesPlayers { get; set; }
        public DbSet<PickupScoreRevision> PickupScoreRevisions { get; set; }
        public DbSet<PickupSeriesManager> PickupSeriesManagers { get; set; }
        public DbSet<PickupGameSet> PickupGameSets { get; set; }
        public DbSet<PickupVenue> PickupVenues { get; set; }
        public DbSet<FacilityProfile> FacilityProfiles { get; set; }
        public DbSet<LeagueNightScramble> LeagueNightScrambles { get; set; }
        public DbSet<LeagueNightWorkflow> LeagueNightWorkflows { get; set; }
        public DbSet<LadderWeek> LadderWeeks { get; set; }
        public DbSet<LadderWeekSlot> LadderWeekSlots { get; set; }
        public DbSet<LadderGame> LadderGames { get; set; }
        public DbSet<LadderScoreCorrection> LadderScoreCorrections { get; set; }
        public DbSet<LeagueTeamScoreCorrection> LeagueTeamScoreCorrections { get; set; }
        public DbSet<CasualSession> CasualSessions { get; set; }
        public DbSet<CasualParticipant> CasualParticipants { get; set; }
        public DbSet<CasualScore> CasualScores { get; set; }
        public DbSet<CasualSessionAudit> CasualSessionAudits { get; set; }
        public DbSet<EventFacility> EventFacilities { get; set; }
        public DbSet<FacilityProviderIdentity> FacilityProviderIdentities { get; set; }
        public DbSet<FacilityMerge> FacilityMerges { get; set; }
        public DbSet<PickupSession> PickupSessions { get; set; }
        public DbSet<PickupRegistration> PickupRegistrations { get; set; }
        public virtual DbSet<Player> Players { get; set; }
        public virtual DbSet<PlayersLeague> PlayersLeagues { get; set; }
        public virtual DbSet<LeagueType> Leagues { get; set; }
        public DbSet<EventType> EventTypes { get; set; }
        public DbSet<TournamentConfiguration> TournamentConfigurations { get; set; }
        public DbSet<TournamentRound> TournamentRounds { get; set; }
        public virtual DbSet<Password> Passwords { get; set; }
        public virtual DbSet<PlayerScore> PlayerScore { get; set; }
        public virtual DbSet<LeagueTeam> LeagueTeam { get; set; }
        public virtual DbSet<KingQueenTeam> KingQueenTeam { get; set; }
        public virtual DbSet<KingQueenPlayer> KingQueenPlayer { get; set; }
        public DbSet<AccountRecoveryRequest> AccountRecoveryRequests { get; set; }
        public virtual DbSet<User> Users { get; set; }
        public DbSet<GoogleAccount> GoogleAccounts { get; set; }
        public virtual DbSet<UserLeague> UserLeagues { get; set; }
        public virtual DbSet<ByeRounds> ByeRounds { get; set; }
        public virtual DbSet<ByePlayer> ByePlayer { get; set; }
        public virtual DbSet<LeagueSettings> LeagueSettings { get; set; }       
        public virtual DbSet<PlayerSignIn> PlayerSignIn { get; set; }
        public virtual DbSet<KingQueenRoundScores> KingQueenRoundScores { get; set; }
        public virtual DbSet<UserRoles> UserRoles { get; set; }
        public virtual DbSet<UsersPlayer> UsersPlayer { get; set; }
        public virtual DbSet<LeagueTeamScore> LeagueTeamScore { get; set; }
        public virtual DbSet<LeagueTeamPlayer> LeagueTeamPlayer { get; set; }
        public virtual DbSet<LeagueSchedule> LeagueSchedule { get; set; }
        public virtual DbSet<LeagueScheduleEvent> LeagueScheduleEvent { get; set; }
        public virtual DbSet<LeagueSignInLocked> LeagueSignInLocked { get; set; }
        public virtual DbSet<KingQueenTopPlayer> KingQueenTopPlayer { get; set; }
        public virtual DbSet<LeagueDivision> LeagueDivision { get; set; }

        protected override void OnConfiguring(DbContextOptionsBuilder optionsBuilder)
        {
            if (!optionsBuilder.IsConfigured)
            {
                // Secrets must come from a local environment variable, never source control.
                var connectionString = Environment.GetEnvironmentVariable("LEAGUESCRAMBLER_DB_CONNECTION");
                if (string.IsNullOrWhiteSpace(connectionString))
                {
                    throw new InvalidOperationException(
                        "Set LEAGUESCRAMBLER_DB_CONNECTION before starting LeagueScrambler.");
                }

                optionsBuilder.UseSqlServer(connectionString, sql => sql.UseCompatibilityLevel(130));
            }
        }

        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            modelBuilder.Entity<PickupVenue>().ToTable("PickupVenue", "dbo");
            var facility = modelBuilder.Entity<FacilityProfile>().ToTable("FacilityProfile", "dbo");
            modelBuilder.Entity<FacilityProviderIdentity>().ToTable("FacilityProviderIdentity", "dbo")
                .HasOne<PickupVenue>().WithMany().HasForeignKey(row => row.VenueId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<FacilityMerge>().ToTable("FacilityMerge", "dbo").HasIndex(row => row.TargetVenueId);
            facility.HasOne(row => row.Venue).WithOne().HasForeignKey<FacilityProfile>(row => row.VenueId)
                .OnDelete(DeleteBehavior.Cascade);
            modelBuilder.Entity<LadderScoreCorrection>().ToTable("LadderScoreCorrection", "dbo");
            modelBuilder.Entity<LeagueTeamScoreCorrection>().ToTable("LeagueTeamScoreCorrection", "dbo");
            var nightly = modelBuilder.Entity<LeagueNightWorkflow>().ToTable("LeagueNightWorkflow", "dbo");
            nightly.HasKey(row => new { row.LeagueId, row.Activity, row.Date });
            nightly.Property(row => row.Activity).HasMaxLength(16);
            nightly.Property(row => row.Date).HasColumnType("date");
            nightly.Property(row => row.Version).IsConcurrencyToken();
            nightly.HasOne<LeagueType>().WithMany().HasForeignKey(row => row.LeagueId).OnDelete(DeleteBehavior.Restrict);
            var nightScramble = modelBuilder.Entity<LeagueNightScramble>().ToTable("LeagueNightScramble", "dbo");
            var priorities = modelBuilder.Entity<KingQueenPriorityHistory>().ToTable("KingQueenPriorityHistory", "dbo");
            priorities.HasKey(row => new { row.LeagueId, row.ScrambleNumber });
            priorities.Property(row => row.Played).HasColumnType("date");
            priorities.Property(row => row.Evidence).HasMaxLength(64).IsRequired();
            priorities.Property(row => row.Document).IsRequired();
            priorities.HasOne<LeagueType>().WithMany().HasForeignKey(row => row.LeagueId).OnDelete(DeleteBehavior.Cascade);
            nightScramble.HasKey(row => new { row.LeagueId, row.Activity, row.Date, row.RequestId });
            nightScramble.Property(row => row.Activity).HasMaxLength(16);
            nightScramble.Property(row => row.Date).HasColumnType("date");
            nightScramble.HasOne<LeagueNightWorkflow>().WithMany().HasForeignKey(row => new { row.LeagueId, row.Activity, row.Date }).OnDelete(DeleteBehavior.Restrict);
            var ladderWeek = modelBuilder.Entity<LadderWeek>().ToTable("LadderWeek", "dbo");
            ladderWeek.Property(row => row.Version).IsConcurrencyToken();
            ladderWeek.HasIndex(row => new { row.LeagueId, row.WeekNumber }).IsUnique();
            ladderWeek.HasOne<LeagueType>().WithMany().HasForeignKey(row => row.LeagueId).OnDelete(DeleteBehavior.Restrict);
            var ladderSlot = modelBuilder.Entity<LadderWeekSlot>().ToTable("LadderWeekSlot", "dbo");
            ladderSlot.HasKey(row => new { row.WeekId, row.PlayerId });
            ladderSlot.HasIndex(row => new { row.WeekId, row.PlayingPlayerId }).IsUnique();
            ladderSlot.HasIndex(row => new { row.WeekId, row.Court, row.Seat }).IsUnique();
            ladderSlot.HasOne<LadderWeek>().WithMany().HasForeignKey(row => row.WeekId).OnDelete(DeleteBehavior.Restrict);
            ladderSlot.HasOne<Player>().WithMany().HasForeignKey(row => row.PlayerId).OnDelete(DeleteBehavior.Restrict);
            ladderSlot.HasOne<Player>().WithMany().HasForeignKey(row => row.PlayingPlayerId).OnDelete(DeleteBehavior.Restrict);
            var ladderGame = modelBuilder.Entity<LadderGame>().ToTable("LadderGame", "dbo");
            ladderGame.HasKey(row => new { row.WeekId, row.Court, row.Number });
            ladderGame.HasOne<LadderWeek>().WithMany().HasForeignKey(row => row.WeekId).OnDelete(DeleteBehavior.Restrict);

            var casualSession = modelBuilder.Entity<CasualSession>().ToTable("CasualSession", "dbo");
            casualSession.Property(row => row.Version).IsConcurrencyToken();
            casualSession.HasIndex(row => new { row.LeagueId, row.LocalDate, row.LocalTime });
            casualSession.HasOne<LeagueType>().WithMany().HasForeignKey(row => row.LeagueId).OnDelete(DeleteBehavior.Restrict);
            var casualParticipant = modelBuilder.Entity<CasualParticipant>().ToTable("CasualParticipant", "dbo");
            casualParticipant.HasKey(row => new { row.SessionId, row.PlayerId });
            casualParticipant.HasOne<CasualSession>().WithMany().HasForeignKey(row => row.SessionId).OnDelete(DeleteBehavior.Restrict);
            casualParticipant.HasOne<Player>().WithMany().HasForeignKey(row => row.PlayerId).OnDelete(DeleteBehavior.Restrict);
            var casualScore = modelBuilder.Entity<CasualScore>().ToTable("CasualScore", "dbo");
            casualScore.HasKey(row => new { row.SessionId, row.PlayerId, row.Position });
            casualScore.HasOne<CasualParticipant>().WithMany().HasForeignKey(row => new { row.SessionId, row.PlayerId }).OnDelete(DeleteBehavior.Restrict);
            var casualAudit = modelBuilder.Entity<CasualSessionAudit>().ToTable("CasualSessionAudit", "dbo");
            casualAudit.HasOne<CasualSession>().WithMany().HasForeignKey(row => row.SessionId).OnDelete(DeleteBehavior.Restrict);

            var eventFacility = modelBuilder.Entity<EventFacility>().ToTable("EventFacility", "dbo");
            eventFacility.HasOne(row => row.League).WithOne().HasForeignKey<EventFacility>(row => row.LeagueId)
                .OnDelete(DeleteBehavior.Cascade);
            eventFacility.HasOne(row => row.Venue).WithMany().HasForeignKey(row => row.VenueId).OnDelete(DeleteBehavior.Restrict);
            eventFacility.HasOne<User>().WithMany().HasForeignKey(row => row.LeadAdminId).OnDelete(DeleteBehavior.SetNull);
            modelBuilder.Entity<PickupSeries>().ToTable("PickupSeries", "dbo");
            modelBuilder.Entity<PickupSeriesPlayer>().ToTable("PickupSeriesPlayer", "dbo").HasKey(row => new { row.SeriesId, row.PlayerId });
            modelBuilder.Entity<PickupSeriesPlayer>().Property(row => row.HiddenFromDefaultSignIn).HasDefaultValue(false);
            modelBuilder.Entity<PickupScoreRevision>().ToTable("PickupScoreRevision", "dbo").HasKey(row => new { row.GameSetId, row.Version });
            modelBuilder.Entity<PickupSeriesManager>().ToTable("PickupSeriesManager", "dbo").HasKey(row => new { row.SeriesId, row.AccountId });
            modelBuilder.Entity<PickupSeries>().HasIndex(row => row.LegacyLeagueId).IsUnique().HasFilter("[LegacyLeagueId] IS NOT NULL");
            modelBuilder.Entity<PickupGameSet>().HasIndex(row => new { row.SessionId, row.RequestId }).IsUnique().HasFilter("[RequestId] IS NOT NULL");
            modelBuilder.Entity<PickupGameSet>().Property(row => row.IsActive).HasDefaultValue(true);
            var pickup = modelBuilder.Entity<PickupSession>().ToTable("PickupSession", "dbo");
            pickup.HasIndex(row => new { row.SeriesId, row.LocalDate }).IsUnique().HasFilter("[SeriesId] IS NOT NULL");
            pickup.HasOne<User>().WithMany().HasForeignKey(session => session.OrganizerId).OnDelete(DeleteBehavior.Restrict);
            pickup.HasOne<PickupSeries>().WithMany().HasForeignKey(row => row.SeriesId).OnDelete(DeleteBehavior.Restrict);
            pickup.HasOne(session => session.Venue).WithMany().HasForeignKey(session => session.VenueId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<PickupGameSet>().ToTable("PickupGameSet", "dbo").HasOne<PickupSession>().WithMany()
                .HasForeignKey(set => set.SessionId).OnDelete(DeleteBehavior.Restrict);
            var registration = modelBuilder.Entity<PickupRegistration>().ToTable("PickupRegistration", "dbo");
            registration.Property(row => row.AttendanceTouched).HasDefaultValue(false);
            registration.HasOne<PickupSession>().WithMany().HasForeignKey(row => row.SessionId).OnDelete(DeleteBehavior.Restrict);
            registration.HasOne<User>().WithMany().HasForeignKey(row => row.AccountId).OnDelete(DeleteBehavior.Restrict);
            registration.HasOne<Player>().WithMany().HasForeignKey(row => row.PlayerId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<AccountRecoveryRequest>().HasIndex(request => new { request.UserId, request.CreatedUtc });
            modelBuilder.Entity<Player>().ToTable("Player", "dbo");
            modelBuilder.Entity<LeagueScheduleEvent>().ToTable("LeagueScheduleEvent", "dbo");
            modelBuilder.Entity<PlayersLeague>().ToTable("PlayersLeague", "dbo");
            modelBuilder.Entity<LeagueType>().ToTable("LeagueType", "dbo");
            modelBuilder.Entity<LeagueType>().Property(e => e.IsActive).HasDefaultValue(true);
            modelBuilder.Entity<LeagueType>().Property(e => e.Format).HasDefaultValue(LeagueFormat.TeamPlayAndKingQueen);
            modelBuilder.Entity<LeagueType>().ToTable(table => table.HasCheckConstraint("CK_LeagueType_Format",
                "[Format] BETWEEN 0 AND 5 AND (EventTypeId = 1 OR [Format] = 0)"));
            modelBuilder.Entity<EventType>().ToTable("EventType", "dbo");
            var tournament = modelBuilder.Entity<TournamentConfiguration>().ToTable("TournamentConfiguration", "dbo");
            tournament.HasKey(details => details.LeagueId);
            tournament.Property(details => details.Version).IsConcurrencyToken();
            tournament.HasOne<LeagueType>().WithOne().HasForeignKey<TournamentConfiguration>(details => details.LeagueId)
                .OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<LeagueType>().HasOne<EventType>().WithMany()
                .HasForeignKey(league => league.EventTypeId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<Password>().ToTable("Password", "dbo");
            modelBuilder.Entity<PlayerScore>().ToTable("PlayerScore", "dbo");
            modelBuilder.Entity<LeagueTeam>().ToTable("LeagueTeam", "dbo");
            modelBuilder.Entity<LeagueSchedule>()
                .HasOne(ls => ls.Team1)
                .WithMany()
                .HasForeignKey(ls => ls.Team1Id)
                .OnDelete(DeleteBehavior.Restrict); // Keep cascade for Team1Id

            modelBuilder.Entity<LeagueSchedule>()
                .HasOne(ls => ls.Team2)
                .WithMany()
                .HasForeignKey(ls => ls.Team2Id)
                .OnDelete(DeleteBehavior.Restrict); // Restrict or No Action for Team2Id

            modelBuilder.Entity<LeagueSchedule>()
                .HasOne(ls => ls.League)
                .WithMany()
                .HasForeignKey(ls => ls.LeagueId)
                .OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<LeagueTeamScore>()
                .HasOne(lt => lt.LeagueTeam)
                .WithMany()
                .HasForeignKey(lt => lt.LeagueTeamId)
                .OnDelete(DeleteBehavior.Cascade);

            modelBuilder.Entity<LeagueTeamScore>()
                .HasOne(lt => lt.OpponentsTeam)
                .WithMany() // or .WithMany(...)
                .HasForeignKey(lt => lt.OpponentsLeagueTeamId)
                .OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<LeagueTeamPlayer>().ToTable("LeagueTeamPlayer", "dbo");
            modelBuilder.Entity<KingQueenPlayer>().ToTable("KingQueenPlayer", "dbo");
            modelBuilder.Entity<KingQueenTeam>().ToTable("KingQueenTeam", "dbo");
            modelBuilder.Entity<User>().ToTable("User", "dbo");
            // Match the existing dbo.User -> dbo.UserRoles FK. The plural
            // navigation name must not introduce a nonexistent shadow column.
            modelBuilder.Entity<User>()
                .HasOne(u => u.UserRoles)
                .WithMany()
                .HasForeignKey(u => u.UserRoleId);
            modelBuilder.Entity<UserLeague>().ToTable("UserLeague", "dbo");
            modelBuilder.Entity<KingQueenRoundScores>().ToTable("KingQueenRoundScores", "dbo");
            modelBuilder.Entity<ByeRounds>().ToTable("ByeRounds", "dbo");
            modelBuilder.Entity<ByePlayer>().ToTable("ByePlayer", "dbo");
            modelBuilder.Entity<LeagueSettings>().ToTable("LeagueSettings", "dbo");
            modelBuilder.Entity<PlayerSignIn>().ToTable("PlayerSignIn", "dbo");
            modelBuilder.Entity<UserRoles>().ToTable("UserRoles", "dbo");
            modelBuilder.Entity<GoogleAccount>().HasOne<User>().WithMany().HasForeignKey(link => link.UserId).OnDelete(DeleteBehavior.Restrict);
            modelBuilder.Entity<UsersPlayer>().ToTable("UsersPlayer", "dbo");
            modelBuilder.Entity<LeagueSignInLocked>().ToTable("LeagueSignInLocked", "dbo"); 
            modelBuilder.Entity<KingQueenTopPlayer>().ToTable("KingQueenTopPlayer", "dbo");
        }

    }

}

import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of, switchMap, take } from 'rxjs';
import { AuthService } from './auth.service';
import { supportsFixedTeams, supportsKingQueen } from './data-models/league-format';
import { LoginService } from './services/login.service';
import { LeagueService } from './services/league.service';
import { PlayerService } from './services/player.service';

export const leagueFormatGuard: CanActivateFn = route => {
    const auth = inject(AuthService);
    const leagues = inject(LeagueService);
    const players = inject(PlayerService);
    const router = inject(Router);
    const requested = Number(route.queryParamMap.get('leagueId'));
    const home = () => router.createUrlTree(['/'], { queryParams: requested ? { leagueId: requested } : {} });
    return auth.isLoggedIn$.pipe(take(1), switchMap(signedIn => {
        const events = leagues.leaguesAvailable.length ? of(leagues.leaguesAvailable) :
            signedIn ? leagues.getLeagues() : requested ? players.GetLeagues() : of([]);
        return events.pipe(switchMap(rows => {
            const id = requested || leagues.preferredLeagueId || rows[0]?.id;
            const event = rows.find(row => row.id === id);
            if (!event) return of(true);
            if (event.eventTypeId === 2) return of(true);
            const compatible = route.data['competition'] === 'team' ?
                supportsFixedTeams(event.format) : supportsKingQueen(event.format);
            if (!compatible) return of(router.createUrlTree(['/'], { queryParams: { leagueId: event.id } }));
            if (requested && signedIn) leagues.setSelectedLeague(event.id);
            return of(true);
        }));
    }), catchError(() => of(home())));
};

export const nightManagementGuard: CanActivateFn = route => {
    const router = inject(Router);
    const fallback = router.createUrlTree(['/access-denied']);
    const leagueId = Number(route.paramMap.get('leagueId'));
    return inject(LoginService).getManagementAccess(leagueId).pipe(
        map(access => access.canManage || fallback),
        catchError(() => of(fallback)));
};

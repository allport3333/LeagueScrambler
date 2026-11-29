import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { LoginService } from '../services/login.service';

export const ladderManagementGuard: CanActivateFn = route => {
    const leagueId = Number(route.paramMap.get('leagueId'));
    const fallback = inject(Router).createUrlTree(['/ladder', leagueId, 'play']);
    return inject(LoginService).getManagementAccess(leagueId).pipe(
        map(access => access.canManage || fallback),
        catchError(() => of(fallback))
    );
};

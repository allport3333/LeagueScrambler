import { Injectable, Inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { TokenResponse } from '../data-models/tokenResponse.model';
import { Leagues } from '../data-models/leagues.model';
import { tap, catchError, map, switchMap } from 'rxjs/operators';
import { of, throwError } from 'rxjs';
import { Observable } from 'rxjs';
import { backgroundPageRequest } from '../page-readiness';

@Injectable({
    providedIn: 'root'
})
export class LoginService {
    constructor(@Inject('BASE_URL') public baseUrl: string, public httpClient: HttpClient) { }

    // Define endpoints for login and other actions on your backend
    private loginUrl = this.baseUrl + 'api/Login/login';
    private userInfoUrl = this.baseUrl + 'api/Login/getuserinfo';
    private logoutUrl = this.baseUrl + 'api/Login/logout';
    private userLeaguesUrl = this.baseUrl + 'api/Login/getuserleagues';
    private registerUrl = this.baseUrl + 'api/Login/register';
    private isauthenticated = this.baseUrl + 'api/Login/isauthenticated';
    private updateSettingUrl = this.baseUrl + 'api/Login/updatesetting';
    private getLeagueSettings = this.baseUrl + 'api/Login/GetSettingValue';
    private getUsersRoleUrl = this.baseUrl + 'api/Login/GetUsersRole';
    private getUsersPlayerUrl = this.baseUrl + 'api/Login/GetUsersPlayer';
    private forgotPasswordUrl = this.baseUrl + 'api/Login/forgotpassword'; // Define your password recovery endpoint
    private resetPasswordUrl = this.baseUrl + 'api/Login/resetpassword'; // Define your password recovery endpoint
    login(email: string, password: string) {
        const loginData = {
            email: email,
            password: password
        };

        return this.httpClient.post(this.loginUrl, loginData, { withCredentials: true });
    }

    getUsersRole(): Observable<any> {
        return this.httpClient.get(this.getUsersRoleUrl);
    }

    getUsersPlayer(): Observable<any> {
        return this.httpClient.get(this.getUsersPlayerUrl);
    }

    logout() {
        // Make an HTTP POST request to the logout endpoint
        return this.httpClient.post(this.logoutUrl, {}, { withCredentials: true });
    }

    isLoggedIn() {
        return this.httpClient.get<boolean>(this.isauthenticated, { withCredentials: true }); // Include the 'withCredentials' option
    }

    getManagementAccess(leagueId: number | null): Observable<{ role: string; canManage: boolean }> {
        return this.getUsersRole().pipe(
            switchMap(({ role }) => role === 'Manager' && leagueId
                ? this.getUserLeagues().pipe(map(leagues => ({ role, canManage: leagues.some(league => league.id === leagueId &&
                    (league.canManageLeague || league.canManageTournament)) })))
                : of({ role, canManage: role === 'Admin' && !!leagueId })),
            catchError(() => of({ role: '', canManage: false }))
        );
    }

    setLeagueManager(leagueId: number, email: string, assigned: boolean) {
        return this.httpClient.put(this.baseUrl + 'api/Login/LeagueManager/' + leagueId, { email, assigned });
    }

    // Method for user registration
    register(email: string, password: string, firstName: string, lastName: string) {
        const registerData = {
            email: email,
            password: password,
            firstName: firstName,
            lastName: lastName
        };

        return this.httpClient.post<{ message: string; userId: number }>(this.registerUrl, registerData, { withCredentials: true });
    }


    // Fetch user information
    getUserInfo() {
        return this.httpClient.get(this.userInfoUrl, { withCredentials: true });
    }

    // Fetch user leagues
    getUserLeagues() {
        return this.httpClient.get<Leagues[]>(this.userLeaguesUrl, { withCredentials: false });
    }

    getLeagueAfterSignIn(preferred: number | null) {
        return this.httpClient.get<{leagueId: number | null}>(this.baseUrl + 'api/Login/league-after-sign-in', {
            params: preferred ? {preferredLeagueId: preferred} : {}, context: backgroundPageRequest()
        });
    }

    updateSetting(settingName: string, settingValue: string, leagueId: number) {
        return this.httpClient.post(this.updateSettingUrl, {
            settingName,
            settingValue,
            leagueId
        }, { withCredentials: true });
    }

    getSettingValue(settingName: string, leagueId: number): Observable<string> {
        const params = new HttpParams()
            .set('settingName', settingName)
            .set('leagueId', leagueId.toString());

        return this.httpClient.get<{ settingValue?: string }>(this.getLeagueSettings, {
            params,
            withCredentials: true
        }).pipe(map(response => response.settingValue || ''));
    }

    forgotPassword(email: string) {
        const recoveryData = {
            email: email // You may need additional data as required by your API
        };

        return this.httpClient.post(this.forgotPasswordUrl, recoveryData, { withCredentials: true })
            .pipe(
                catchError((error) => {
                    // Handle the error and create an error message
                    const errorMessage = 'Failed to initiate password recovery';
                    console.error(errorMessage, error);
                    return throwError(errorMessage); // Return an error observable
                })
            );
    }

    resetPassword(password: string, token: string) {
        const recoveryData = {
            password: password,
            token: token
        };
        return this.httpClient.post(this.resetPasswordUrl, recoveryData, { withCredentials: true });
    }
}

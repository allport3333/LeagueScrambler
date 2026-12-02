import { ChangeDetectionStrategy, Component, Input, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { Settings, View } from './rotating-pairs';
import { PageLoadingComponent } from '../page-loading.component';
import { parseWallTimes, wallTimes } from '../league-time';

@Component({
  selector: 'app-rotating-pairs-settings',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [FormsModule, MatButtonModule, PageLoadingComponent],
  templateUrl: './rotating-pairs-settings.component.html',
  styleUrl: './rotating-pairs-settings.component.css',
})
export class RotatingPairsSettingsComponent implements OnInit {
  @Input({ required: true }) leagueId: number;
  private http = inject(HttpClient);
  settings: Settings;
  revision: number;
  slots = '';
  playDay = '';
  readonly weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  busy = false;
  error = '';
  message = '';
  private get endpoint() {
    return '/api/leagues/' + this.leagueId + '/rotating-pairs';
  }
  ngOnInit() {
    void this.load();
  }
  async load() {
    this.error = '';
    this.message = '';
    try {
      const view = await firstValueFrom(this.http.get<View>(this.endpoint));
      this.settings = view.season.settings;
      this.settings.sessionMinutes ??= 90;
      this.slots = wallTimes(this.settings.slots);
      this.playDay = view.playDay;
      this.revision = view.revision;
    } catch {
      this.error = 'League settings could not be loaded.';
    }
  }
  async save() {
    if (this.busy) return;
    const slots = parseWallTimes(this.slots);
    if (!slots) {
      this.error = 'Enter start times such as 7:00 PM or 8:30 PM, separated by commas.';
      this.message = '';
      return;
    }
    this.busy = true;
    this.error = '';
    this.message = '';
    try {
      const settings = { ...this.settings, slots };
      const response = await firstValueFrom(
        this.http.post<{ revision: number }>(this.endpoint, {
          action: 'settings',
          revision: this.revision,
          playDay: this.playDay,
          settings,
        }),
      );
      this.revision = response.revision;
      this.slots = wallTimes(slots);
      this.message = 'League settings saved.';
      window.dispatchEvent(
        new CustomEvent('rotating-pairs-settings', {
          detail: { leagueId: this.leagueId, signIn: settings.signIn },
        }),
      );
    } catch (e) {
      this.error = e.error?.message || 'League settings could not be saved.';
    } finally {
      this.busy = false;
    }
  }
}

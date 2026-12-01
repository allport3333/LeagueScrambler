import { PageReadiness } from './page-readiness';
import { PwaService } from './pwa/pwa.service';
import { Component, ChangeDetectionStrategy } from '@angular/core';
@Component({
    selector: 'app-root',
    templateUrl: './app.component.html',
    styleUrls: ['./app.component.css'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class AppComponent {
  title = 'app';
  constructor(public pwa: PwaService, public page: PageReadiness) {}
}

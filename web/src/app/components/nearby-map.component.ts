import {
  AfterViewInit,
  Component,
  ElementRef,
  NgZone,
  OnDestroy,
  ViewChild,
  effect,
  inject,
  signal,
} from '@angular/core';
import * as L from 'leaflet';
import { CartSyncStore } from '../services/cartsync-store.service';

@Component({
  selector: 'app-nearby-map',
  template: `
    <section class="nearby-map-card" aria-label="Interactive nearby radius map">
      <div class="nearby-map-head">
        <div>
          <strong>{{ store.areaDisplayLabel() }}</strong>
          <small>
            Tap map to move pin · Radius {{ store.maxWalkM() }} m · Lat {{ store.effectiveOrigin().lat.toFixed(4) }}, Lng {{ store.effectiveOrigin().lng.toFixed(4) }}
          </small>
        </div>
        <div class="map-head-actions">
          <label class="toggle-check">
            <input
              type="checkbox"
              [checked]="syncZoomToRadius()"
              (change)="syncZoomToRadius.set($any($event.target).checked)"
            />
            <span>Zoom adjusts radius</span>
          </label>
          <a
            class="secondary-button"
            [href]="googleMapsUrl()"
            target="_blank"
            rel="noopener noreferrer"
          >
            Google Maps ↗
          </a>
        </div>
      </div>

      <div class="map-radius-presets" aria-label="Quick radius presets">
        @for (r of radiusPresets; track r) {
          <button
            type="button"
            class="category-chip"
            [class.selected]="store.maxWalkM() === r"
            (click)="selectPresetRadius(r)"
          >
            {{ r >= 1000 ? (r / 1000) + ' km' : r + ' m' }}
          </button>
        }
      </div>

      <div #mapEl class="nearby-leaflet-canvas"></div>
    </section>
  `,
})
export class NearbyMapComponent implements AfterViewInit, OnDestroy {
  readonly store = inject(CartSyncStore);
  private readonly zone = inject(NgZone);
  @ViewChild('mapEl') private mapEl?: ElementRef<HTMLDivElement>;

  readonly syncZoomToRadius = signal(true);
  readonly radiusPresets = [250, 500, 1000, 2500, 5000];

  private map: L.Map | null = null;
  private radiusCircle: L.Circle | null = null;
  private userMarker: L.CircleMarker | null = null;
  private pickupLayer: L.LayerGroup | null = null;
  private suppressZoomSync = false;
  private lastLat: number | null = null;
  private lastLng: number | null = null;

  constructor() {
    // Only update circle radius when maxWalkM changes.
    effect(() => {
      const radius = this.store.maxWalkM();
      if (this.radiusCircle) {
        this.zone.runOutsideAngular(() => {
          this.radiusCircle!.setRadius(radius);
        });
      }
    });

    // Only pan/re-center when coordinates actually change.
    effect(() => {
      const { lat, lng } = this.store.effectiveOrigin();
      if (!this.map || !this.radiusCircle || !this.userMarker) return;
      if (this.lastLat === lat && this.lastLng === lng) return;
      this.lastLat = lat;
      this.lastLng = lng;
      const radius = this.store.maxWalkM();
      this.zone.runOutsideAngular(() => {
        const pos = L.latLng(lat, lng);
        this.radiusCircle!.setLatLng(pos);
        this.userMarker!.setLatLng(pos);
        this.suppressZoomSync = true;
        this.map!.setView(pos, this.zoomForRadius(radius), { animate: false });
        window.setTimeout(() => {
          this.suppressZoomSync = false;
        }, 250);
      });
    });

    // Only rebuild pickup markers when pickupPoints list changes.
    effect(() => {
      const points = this.store.pickupPoints();
      this.zone.runOutsideAngular(() => {
        this.renderPickupMarkers(points);
      });
    });
  }

  googleMapsUrl(): string {
    const { lat, lng } = this.store.effectiveOrigin();
    return `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(5)},${lng.toFixed(5)}`;
  }

  selectPresetRadius(meters: number): void {
    this.suppressZoomSync = true;
    this.store.setMaxWalkM(meters);
    if (this.map && this.radiusCircle) {
      this.zone.runOutsideAngular(() => {
        this.radiusCircle!.setRadius(meters);
        this.map!.setView(this.radiusCircle!.getLatLng(), this.zoomForRadius(meters), { animate: true });
      });
    }
    window.setTimeout(() => {
      this.suppressZoomSync = false;
    }, 300);
  }

  ngAfterViewInit(): void {
    const el = this.mapEl?.nativeElement;
    if (!el || typeof window === 'undefined') return;
    if (typeof navigator !== 'undefined' && navigator.userAgent.includes('jsdom')) return;

    const origin = this.store.effectiveOrigin();
    const radius = this.store.maxWalkM();
    this.lastLat = origin.lat;
    this.lastLng = origin.lng;

    // Run Leaflet completely outside NgZone so pan/zoom never triggers Angular change detection per frame.
    this.zone.runOutsideAngular(() => {
      const map = L.map(el, {
        center: [origin.lat, origin.lng],
        zoom: this.zoomForRadius(radius),
        zoomControl: true,
        preferCanvas: true,
        zoomSnap: 1,
        wheelDebounceTime: 100,
      });
      this.map = map;

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
        updateWhenIdle: true,
        keepBuffer: 2,
      }).addTo(map);

      this.radiusCircle = L.circle([origin.lat, origin.lng], {
        radius,
        color: '#215b43',
        fillColor: '#65dc8a',
        fillOpacity: 0.2,
        weight: 2,
      }).addTo(map);

      this.userMarker = L.circleMarker([origin.lat, origin.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: '#215b43',
        fillOpacity: 1,
      })
        .bindTooltip('Your selected location', { direction: 'top' })
        .addTo(map);

      this.pickupLayer = L.layerGroup().addTo(map);
      this.renderPickupMarkers(this.store.pickupPoints());

      map.on('click', (ev: L.LeafletMouseEvent) => {
        this.zone.run(() => {
          this.lastLat = ev.latlng.lat;
          this.lastLng = ev.latlng.lng;
          const pos = L.latLng(ev.latlng.lat, ev.latlng.lng);
          this.radiusCircle?.setLatLng(pos);
          this.userMarker?.setLatLng(pos);
          this.store.setCustomCoords(ev.latlng.lat, ev.latlng.lng);
        });
      });

      map.on('zoomend', () => {
        if (!this.syncZoomToRadius() || this.suppressZoomSync) return;
        const computed = this.radiusForZoom(map.getZoom());
        if (computed !== this.store.maxWalkM()) {
          this.zone.run(() => {
            this.store.setMaxWalkM(computed);
          });
        }
      });
    });
  }

  ngOnDestroy(): void {
    this.zone.runOutsideAngular(() => {
      this.map?.remove();
      this.map = null;
    });
  }

  private renderPickupMarkers(
    points: { id: string; label: string; lat?: number; lng?: number }[],
  ): void {
    if (!this.pickupLayer) return;
    this.pickupLayer.clearLayers();
    for (const pt of points) {
      if (typeof pt.lat !== 'number' || typeof pt.lng !== 'number') continue;
      L.circleMarker([pt.lat, pt.lng], {
        radius: 6,
        color: '#215b43',
        weight: 2,
        fillColor: '#e6ce8d',
        fillOpacity: 0.95,
      })
        .bindPopup(`<b>${pt.label}</b><br/>Public pickup point`)
        .addTo(this.pickupLayer);
    }
  }

  private zoomForRadius(meters: number): number {
    if (meters <= 250) return 17;
    if (meters <= 500) return 16;
    if (meters <= 1000) return 15;
    if (meters <= 2500) return 14;
    return 13;
  }

  private radiusForZoom(zoom: number): number {
    if (zoom >= 17) return 250;
    if (zoom === 16) return 500;
    if (zoom === 15) return 1000;
    if (zoom === 14) return 2500;
    return 5000;
  }
}

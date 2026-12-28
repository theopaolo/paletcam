// ---------------------------------------------------------------------------
//  Domain models
// ---------------------------------------------------------------------------

interface Window {
  __sharedPanelEscapeHandlerBound?: boolean;
}

/** An RGB color with integer channels (0–255). */
interface RgbColor {
  r: number;
  g: number;
  b: number;
}

/** HSL color (h: 0–360, s/l: 0–1). */
interface HslColor {
  h: number;
  s: number;
  l: number;
}

/** Normalized crop rectangle (values are 0–1 fractions of the source image). */
interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Pixel-space crop rectangle (absolute pixel coordinates). */
interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Known moderation statuses for community catches. */
type ModerationStatus = "TO_MODERATE" | "PUBLIC" | "REJECTED" | "PRIVATE";

/** A saved palette entry as stored in IndexedDB. Legacy entries may lack capture metadata. */
interface PolaroidRenderSettings {
  footerLabel: string;
  showColorNames?: boolean;
}

interface Palette {
  id: number;
  timestamp: string;
  colors: RgbColor[];
  /** Set on a catch from the community feed, which has no local record. */
  community?: {
    userName: string;
    polaroidUrl: string;
    squareUrl: string;
    url: string;
  };
  photoBlob?: Blob | null;
  previewBlob?: Blob | null;
  previewFooterLabel?: string | null;
  previewGalleryBlob?: Blob | null;
  previewGalleryFooterLabel?: string | null;
  previewViewerBlob?: Blob | null;
  previewViewerFooterLabel?: string | null;
  hasPhotoAsset?: boolean;
  captureAspectRatio?: string;
  captureCropRect?: CropRect | null;
  captureMode?: CaptureMode;
  ralMatch?: RalMatchRecord;
  polaroidRenderSettings?: PolaroidRenderSettings | null;
  polaroidColorNames?: string[] | null;
  remoteCatchId: string | null;
  remoteOwnerAccountKey: string | null;
  moderationStatus: ModerationStatus | null;
  postedAt: string | null;
  moderationUpdatedAt: string | null;
  lastModerationCheckAt: string | null;
  /** ISO timestamp of when the capture was starred, or `null` when it is not a favourite. */
  favoritedAt: string | null;
  /** What the user wrote on the back. Absent on a copy that has never held a note, `null` once erased. */
  note?: string | null;
  /** Stable identity on the private backup server; assigned at creation, backfilled by the v9 migration. */
  backupUid?: string | null;
  /** ISO timestamp of the last change awaiting backup upload, or `null` when clean (indexed like `favoritedAt`). */
  backupDirtyAt?: string | null;
  /** ISO timestamp of the last successful backup upload, or `null` before the first one. */
  backupUploadedAt?: string | null;
  /** sha256 of the server document this device last uploaded or applied, or `null` when unknown. */
  backupRemoteHash?: string | null;
}

/** Pending server-side deletion for a palette that was removed locally. */
interface BackupTombstoneRecord {
  backupUid: string;
  deletedAt: string;
}

/** Credentials parsed from a `paletcam-<accountId>-<secret>` recovery code. */
interface BackupCredentials {
  accountId: string;
  secret: string;
}

interface BackupServiceStatus {
  phase: "idle" | "flushing";
  paired: boolean;
  errorCode: string | null;
  progress: { total: number; dirty: number; backedUp: number } | null;
  /** Downloads of the running sync pass, or `null` when nothing is downloading. */
  pullProgress: { phase: "preparing" | "downloading"; fetched: number; total: number } | null;
  lastFlushAt: string | null;
}

type PalettePreviewVariant = "gallery" | "viewer";

interface PaletteAssetRecord {
  paletteId: number;
  photoBlob: Blob;
}

interface PalettePreviewRecord {
  paletteId: number;
  variant: PalettePreviewVariant;
  blob: Blob;
  footerLabel: string | null;
}

interface PaletteStorageMetadataRecord {
  key: string;
  version?: number;
  completedAt?: string;
  sessionId?: string;
  state?: "staging";
  stagedCount?: number;
  createdAtMs?: number;
  updatedAtMs?: number;
}

interface PaletteImportStagingRecord {
  sessionId: string;
  ordinal: number;
  palette: Omit<Palette, "id"> & { photoBlob: Blob };
}

/** Copy-mode identifiers used throughout the UI. */
type CopyMode = "rgb" | "hex" | "hsl";

// ---------------------------------------------------------------------------
//  App settings
// ---------------------------------------------------------------------------

type CaptureMode = "palette" | "ral";
type CollectionViewMode = "grid" | "bands" | "swatch" | "spectrum" | "rings" | "calendar";
type PaletteAnalysisProfile = "expressive" | "perceptual" | "custom";

type PaletteExtractionAlgorithm = "grid" | "median-cut";

interface GridSettings {
  sampleRowCount: number;
  sampleColCount: number;
  sampleRadius: number;
}

/** Quantization color space: 'rgb' (default) or 'oklch' (perceptually uniform). */
type QuantizationColorSpace = "rgb" | "oklch";

interface MedianCutSettings {
  quantizedPoolSize: number;
  maxQuantizerPixels: number;
}

type NeutralBalance = "color" | "balanced" | "neutrals";

interface HybridSettings {
  repulsionRadius: number;
  spreadStrength: number;
  rarityStrength: number;
  tone: number;
  neutralBalance: NeutralBalance;
  loyaltyStrength: number;
}

interface PaletteScoringWeights {
  chromaWeight: number;
  lumaSpreadWeight: number;
  rarityWeight: number;
  diversityWeight: number;
}

interface AppSettings {
  collectionViewMode: CollectionViewMode;
  /** Cards per row in each collection view, its zoom level. */
  collectionColumns: Record<CollectionViewMode, number>;
  /** Same for the community gallery, which keeps its own zoom and starts on the largest cards. */
  communityColumns: Record<CollectionViewMode, number>;
  locale: "fr" | "en";
  performanceHudEnabled: boolean;
  originBadgesEnabled: boolean;
  polaroidFooterLabel: string;
  /** ISO timestamp of the last successful palette export, or `null` before the first one. */
  lastBackupAt: string | null;
  medianCut: MedianCutSettings;
  hybrid: HybridSettings;
}

/** Deep-partial variant for updateAppSettings — nested groups accept partial patches. */
interface AppSettingsPatch {
  collectionViewMode?: CollectionViewMode;
  collectionColumns?: Partial<Record<CollectionViewMode, number>>;
  communityColumns?: Partial<Record<CollectionViewMode, number>>;
  locale?: "fr" | "en";
  performanceHudEnabled?: boolean;
  originBadgesEnabled?: boolean;
  polaroidFooterLabel?: string;
  lastBackupAt?: string | null;
  medianCut?: Partial<MedianCutSettings>;
  hybrid?: Partial<HybridSettings>;
}

interface AppSettingsStore {
  currentSettings: AppSettings;
  listeners: Set<(settings: AppSettings) => void>;
}

// ---------------------------------------------------------------------------
//  Community / session
// ---------------------------------------------------------------------------

interface CommunityUser {
  id: string;
  name: string;
  email: string;
}

interface CommunitySession {
  token: string;
  email: string;
  user: CommunityUser | null;
}

interface ModerationSyncResult {
  pendingCount: number;
  updatedCount: number;
}

interface PaletteDeleteRemoteCleanupResult {
  attempted: boolean;
  error?: Error;
  /** The server refused for good (not the owner). Retrying cannot succeed. */
  permanent?: boolean;
  remoteCatchId: string;
  status:
    | "not_published"
    | "unpublished"
    | "already_removed"
    | "authentication_required"
    | "failed";
  success: boolean;
}

interface CommunityDeleteOutboxRecord {
  key: string;
  accountKey: string;
  attemptCount: number;
  enqueuedAt: string;
  lastAttemptAt: string | null;
  nextAttemptAt: string | null;
  remoteCatchId: string;
  leaseOwner: string | null;
  leaseToken: string | null;
  leaseExpiresAt: string | null;
}

interface PublicationMeta {
  tone: "public" | "rejected" | "private" | "pending";
  label: string;
  status: ModerationStatus;
}

type PublicationAction = "publish" | "unpublish";

interface ModerationEntry {
  remoteCatchId: string;
  status: ModerationStatus;
}

interface CommunityFeedItem {
  id: string;
  userName: string;
  /** ISO 8601 */
  caughtAt: string;
  /** Lowercase `#rrggbb` */
  colors: string[];
  squareUrl: string;
  polaroidUrl: string;
  /** Public page of the catch on the community site. */
  url: string;
  /** Whether the signed-in reader collected it; absent for an anonymous reader. */
  collected?: boolean;
}

interface PaletteExportProgress {
  completed: number;
  elapsedMs: number;
  phase: "preparing" | "serializing" | "finalizing";
  total: number;
}

interface PaletteExportOptions {
  onProgress?: (progress: PaletteExportProgress) => void;
}

// ---------------------------------------------------------------------------
//  Palette scoring / extraction
// ---------------------------------------------------------------------------

interface ScoringProfile {
  __paletteScoringProfile: true;
  chromaWeight: number;
  lumaSpreadWeight: number;
  rarityWeight: number;
  diversityWeight: number;
}

interface HueRarityMap {
  buckets: number[];
  maxCount: number;
  BUCKET_COUNT: number;
}

interface PaletteExtractionResult {
  colors: RgbColor[];
  chosenIndices?: number[];
  candidates?: unknown[];
  neutralCount?: number;
  neutralThreshold?: number;
  pinnedSeen?: boolean[];
}

interface HybridExtractionSettings extends Partial<HybridSettings> {
  previousColors?: RgbColor[];
  pinnedColors?: RgbColor[];
  darkMassFloor?: number;
  darkGuardScope?: string;
  pinBlock?: string;
}

interface PaletteExtractionOptions {
  algorithm?: PaletteExtractionAlgorithm;
  /** Optional alias for medianCut.colorSpace for direct callers. */
  colorSpace?: QuantizationColorSpace;
  grid?: Partial<GridSettings>;
  medianCut?: Partial<MedianCutSettings>;
  hybrid?: HybridExtractionSettings;
  scoring?: Partial<PaletteScoringWeights> | ScoringProfile;
}

/** A quantized color swatch with its pixel population count. */
interface QuantizedSwatch {
  rgb: number;
  population: number;
}

// ---------------------------------------------------------------------------
//  PaletteColor (rich color wrapper)
// ---------------------------------------------------------------------------

/** OKLCH color representation. */
interface OklchColor {
  l: number;
  c: number;
  h: number;
}

/** Contrast ratios against white and black backgrounds. */
interface ContrastInfo {
  white: number;
  black: number;
}

/**
 * Rich color object returned by createPaletteColor / enrichPaletteColors.
 *
 * Enumerable properties: r, g, b, population (backward-compatible with RgbColor).
 * Non-enumerable getters/methods provide extra info without breaking spreads.
 */
interface PaletteColor extends RgbColor {
  population: number;
  readonly hex: string;
  readonly hsl: HslColor;
  readonly oklch: OklchColor;
  readonly luminance: number;
  readonly isDark: boolean;
  readonly isLight: boolean;
  readonly textColor: string;
  readonly contrast: ContrastInfo;
  css(format?: "rgb" | "hsl" | "oklch" | "hex"): string;
  toString(): string;
}

// ---------------------------------------------------------------------------
//  RAL color matching
// ---------------------------------------------------------------------------

/** A RAL Classic color entry. */
interface RalColor {
  code: string;
  name: string;
  r: number;
  g: number;
  b: number;
}

/** A RAL match result with perceptual distance. */
interface RalMatch {
  ral: RalColor;
  deltaE: number;
}

/** Flattened RAL match record stored on a saved Palette. */
interface RalMatchRecord {
  code: string;
  name: string;
  r: number;
  g: number;
  b: number;
  deltaE: number;
}

// ---------------------------------------------------------------------------
//  Toast UI
// ---------------------------------------------------------------------------

interface StandardToastOptions {
  print?: ToastPrint | null;
  variant?: "error" | "default";
  duration?: number;
  details?: string;
  actionLabel?: string;
  onAction?: () => void;
  onExpire?: () => void;
}

/** The catch a message speaks of, shown on its slip and dyeing it. */
interface ToastPrint {
  source: string;
  /** When it was caught. */
  caption: string;
  /** CSS declarations of the dye, see `getNotePaperStyle`. */
  style: string;
  /** Colors of the other catches it speaks of, as sheets behind the print. */
  sheets: string[];
}

interface UndoToastOptions {
  print?: ToastPrint | null;
  actionLabel?: string;
  duration?: number;
  onUndo?: () => void;
  onExpire?: () => void;
  onDismiss?: (reason: "user-dismiss" | "swipe" | "interrupted" | "programmatic") => void;
}

// ---------------------------------------------------------------------------
//  Collection
// ---------------------------------------------------------------------------

interface SessionGroup {
  id: string;
  title: string;
  palettes: Palette[];
}

interface DayGroup {
  key: string;
  id: string;
  title: string;
  dateLabel: string;
  paletteCount: number;
  palettes: Palette[];
  sessions: SessionGroup[];
}

// ---------------------------------------------------------------------------
//  Camera
// ---------------------------------------------------------------------------

/** Camera facing mode. */
type FacingMode = "environment" | "user";

interface CameraPoint {
  x: number;
  y: number;
}

interface CameraNumericRangeCapability {
  min: number;
  max: number;
  step?: number;
}

interface CameraTrackCapabilities {
  zoom?: CameraNumericRangeCapability;
  exposureCompensation?: CameraNumericRangeCapability;
  exposureMode?: string[];
  focusMode?: string[];
  pointsOfInterest?: boolean | CameraPoint[];
}

interface CameraTrackSettings {
  zoom?: number;
  exposureCompensation?: number;
  frameRate?: number;
}

interface CameraTrackConstraintSet {
  zoom?: number;
  exposureCompensation?: number;
  exposureMode?: string;
  focusMode?: string;
  pointsOfInterest?: CameraPoint[];
}

/** Zoom capability range reported by the camera track. */
interface ZoomCapabilities {
  min: number;
  max: number;
  step: number;
}

/** Exposure compensation capability range reported by the camera track. */
interface ExposureCapabilities {
  min: number;
  max: number;
  step: number;
}

interface CameraStreamInterruptedEvent {
  type: string;
  trackReadyState: MediaStreamTrackState;
}

interface CameraStreamState {
  hasStream: boolean;
  hasVideoTrack: boolean;
  trackReadyState: MediaStreamTrackState;
  videoReadyState: number;
  videoPaused: boolean;
  videoEnded: boolean;
  videoWidth: number;
  videoHeight: number;
  currentTime: number;
}

/** Options accepted by createCameraController. */
interface CameraControllerOptions {
  cameraFeed: HTMLVideoElement | null;
  onCameraActiveChange?: (isActive: boolean) => void;
  onExposureChange?: (exposure: number) => void;
  onZoomChange?: (zoom: number) => void;
  onError?: (error: unknown) => void;
  onStreamInterrupted?: (event: CameraStreamInterruptedEvent) => void;
  initialFacingMode?: FacingMode;
  zoomStep?: number;
}

/** The controller object returned by createCameraController. */
interface CameraController {
  applyExposureCompensation(exposureValue: number): Promise<boolean>;
  destroy(): void;
  applyZoom(zoomValue: number): Promise<boolean>;
  getCurrentExposureCompensation(): number;
  getCurrentZoom(): number;
  getExposureCapabilities(): ExposureCapabilities | null;
  getZoomCapabilities(): ZoomCapabilities | null;
  getFacingMode(): FacingMode;
  getStreamState(): CameraStreamState;
  startStream(): Promise<boolean>;
  setMeteringPoint(point: CameraPoint): Promise<boolean>;
  stopStream(): void;
  supportsMeteringPointSelection(): boolean;
  toggleFacingMode(): Promise<boolean>;
}

// ---------------------------------------------------------------------------
//  UI controller factories
// ---------------------------------------------------------------------------

interface ZoomUiController {
  bindEvents(): void;
  destroy(): void;
  handleZoomChange(zoomValue: number): void;
  initialize(): void;
  setDisabled(): void;
  syncCapabilities(): void;
}

interface ExposureUiController {
  bindEvents(): void;
  destroy(): void;
  handleExposureChange(exposureValue: number): void;
  initialize(): void;
  setDisabled(): void;
  syncCapabilities(): void;
}

interface SwatchCountDrumUiController {
  bindEvents(): void;
  cleanup(): void;
  destroy(): void;
  getValue(): number;
  initialize(swatchCount: number): void;
}

interface SampleGridOverlayController {
  configureGrid(options?: {
    sampleColCount?: number;
    sampleDiameter?: number;
    sampleRowCount?: number;
  }): void;
  ensureBuilt(): void;
  markChosenSquares(chosenIndices?: number[]): void;
  setVisible(isVisible: boolean): void;
  updatePointSizes(): void;
}

interface CaptureMicroInteractions {
  cleanup(): void;
  flyPaletteToThumbnail?(colors: { r: number; g: number; b: number }[]): void;
  pulseCaptureButton(): void;
  triggerCaptureFlash(): void;
}

interface FrozenPinEntry {
  color: RgbColor;
  position: { x: number; y: number } | null;
  grabbed?: boolean;
}

interface FrozenPinStore {
  freeze(
    slot: number,
    color: RgbColor,
    position: { x: number; y: number } | null,
    options?: { grabbed?: boolean },
  ): void;
  release(slot: number): Array<{ slot: number; entry: FrozenPinEntry }>;
  releaseAll(): Array<{ slot: number; entry: FrozenPinEntry }>;
  get(slot: number): FrozenPinEntry | null;
  getEntries(): Array<{ slot: number; color: RgbColor }>;
  has(slot: number): boolean;
  size(): number;
  applyToColors(colors: RgbColor[]): RgbColor[];
  processPresence(
    presence: Array<{ slot: number; presence: number; seen?: boolean }>,
  ): Array<{ slot: number; entry: FrozenPinEntry }>;
  holdThroughRestart(): void;
  reset(): void;
}

interface PerformanceHudController {
  destroy(): void;
  recordFrame(metrics: Record<string, unknown>): void;
  renderHud(now?: number): void;
  setEnabled(enabled: boolean): void;
}

interface VisualEffects {
  setCaptureButtonGlowColor(color: RgbColor): void;
  setCaptureGlowActive(isActive: boolean): void;
}

// ---------------------------------------------------------------------------
//  Collection card lifecycle
// ---------------------------------------------------------------------------

interface CardPositionSnapshot {
  parent: HTMLElement | null;
  nextSibling: ChildNode | null;
}

interface CollectionCardLifecycle {
  ensureEmptyMessage(): void;
  syncDayStateFromCardContainer(cardContainer: HTMLElement | null): void;
  takeCardPositionSnapshot(card: HTMLElement): CardPositionSnapshot;
  restoreCardFromSnapshot(card: HTMLElement, snapshot: CardPositionSnapshot): boolean;
}

interface PreviewAsset {
  /** The pixels of a local capture. A catch from the community feed has a `url` instead. */
  blob?: Blob;
  /** Where the browser fetches a catch from the community feed. */
  url?: string;
  objectUrl?: string;
  source?: string;
}

interface ShareResult {
  status: "shared" | "cancelled" | "unsupported" | "error";
}

// ---------------------------------------------------------------------------
//  Viewer overlay
// ---------------------------------------------------------------------------

interface PaletteViewerOpenOptions {
  palettes?: Palette[];
  initialIndex?: number;
  /** Every slide opens on its verso, the color details, instead of the photo. */
  startOnVerso?: boolean;
  returnFocusTarget?: HTMLElement | null;
  getPalettes?: () => Palette[];
  getPreviewAsset?: (palette: Palette) => Promise<PreviewAsset>;
  onShare?: (palette: Palette) => void | Promise<void>;
  onExport?: (palette: Palette) => void | Promise<void>;
  onExportVerso?: (palette: Palette) => void | Promise<void>;
  onPublish?: (palette: Palette) => void | Promise<void>;
  /** Resolves to the undo slip's thumbnail, where the thrown print lands. */
  onDelete?: (palette: Palette, photoSource: string) => Promise<HTMLElement | null>;
  onToggleFavorite?: (palette: Palette) => unknown;
  /** What was tapped to open the viewer: the first print flies in from there. */
  origin?: HTMLElement | null;
  /** Where a print goes back to when the viewer closes on it. */
  getOrigin?: (palette: Palette) => HTMLElement | null;
  /** Makes the back of the catch writable. Resolves to `false` when the note could not be saved. */
  onSaveNote?: (palette: Palette, note: string) => Promise<boolean>;
  getPublishAction?: (palette: Palette) => PublicationAction;
  getPublicationMeta?: (palette: Palette) => PublicationMeta | null;
  canShare?: (palette: Palette) => boolean;
  canExport?: (palette: Palette) => boolean;
  canPublish?: (palette: Palette) => boolean;
  canDelete?: (palette: Palette) => boolean;
  /** Someone else's catch: it can be looked at and turned over, nothing more. */
  readOnly?: boolean;
  /** Shows "n / total" over the slides; off when the total is only what has loaded so far. */
  showPosition?: boolean;
  /** Who made the catch, shown beside its date; with an `href` the name links to their page. */
  getAttribution?: (palette: Palette) => { label: string; href?: string } | null;
  /** Names the star button for what it does in this session, e.g. "collect". */
  getFavoriteLabels?: () => { favorite: string; unfavorite: string };
  /** Called as the reader lands on a catch, so a paged list can fetch what comes next. */
  onActiveIndexChange?: (index: number, total: number) => void;
}

// ---------------------------------------------------------------------------
//  Error types
// ---------------------------------------------------------------------------

interface ErrorLike {
  name?: string;
  message?: string;
  code?: string;
  status?: number;
  cause?: unknown;
}

interface CommunityApiError extends Error {
  name: "CommunityApiError";
  status: number;
  payload: unknown;
  path: string;
}

interface CommunityServiceError extends Error {
  name: "CommunityServiceError";
  code: string;
  cause?: CommunityApiError | Error | unknown;
  status: number;
}

// ---------------------------------------------------------------------------
//  Vendor shims
// ---------------------------------------------------------------------------

interface PaletcamDexieCollection<TRecord = Palette, TKey = number> {
  delete(): Promise<number>;
  keys(): Promise<IDBValidKey[]>;
  modify(changes: object | ((item: TRecord) => void)): Promise<number>;
  primaryKeys(): Promise<TKey[]>;
}

interface PaletcamDexieWhereClause<TRecord = Palette, TKey = number> {
  anyOf(values: IDBValidKey[]): PaletcamDexieCollection<TRecord, TKey>;
  equals(value: IDBValidKey): PaletcamDexieCollection<TRecord, TKey>;
}

interface PaletcamDexieTable<TRecord = Palette, TKey = number> {
  add(item: object): Promise<TKey>;
  bulkAdd(items: object[]): Promise<unknown>;
  count(): Promise<number>;
  limit(count: number): PaletcamDexieTable<TRecord, TKey>;
  bulkDelete(keys: TKey[]): Promise<void>;
  bulkGet(keys: TKey[]): Promise<Array<TRecord | undefined>>;
  bulkPut(items: object[]): Promise<number>;
  bulkUpdate(items: Array<{ key: TKey; changes: object }>): Promise<number>;
  get(key: TKey): Promise<TRecord | undefined>;
  put(item: object): Promise<TKey>;
  update(key: TKey, changes: object): Promise<number>;
  delete(key: TKey): Promise<void>;
  clear(): Promise<void>;
  orderBy(index: string): PaletcamDexieTable<TRecord, TKey>;
  /** After `orderBy(index)`: the indexed values, without loading the records. */
  keys(): Promise<unknown[]>;
  reverse(): PaletcamDexieTable<TRecord, TKey>;
  toArray(): Promise<TRecord[]>;
  toCollection(): PaletcamDexieCollection<TRecord, TKey>;
  where(index: string): PaletcamDexieWhereClause<TRecord, TKey>;
}

interface PaletcamDb {
  version(ver: number): {
    stores(schema: Record<string, string>): {
      upgrade(
        // biome-ignore lint/suspicious/noExplicitAny: Dexie migration tables are selected dynamically by schema name.
        fn: (tx: { table(name: string): PaletcamDexieTable<any, any> }) => Promise<void> | void,
      ): void;
    };
  };
  transaction<TResult = void>(
    mode: "rw" | "r",
    // biome-ignore lint/suspicious/noExplicitAny: Transactions accept heterogeneous Dexie table instances.
    ...args: [...PaletcamDexieTable<any, any>[], () => Promise<TResult> | TResult]
  ): Promise<TResult>;
  palettes: PaletcamDexieTable<Palette, number>;
  paletteAssets: PaletcamDexieTable<PaletteAssetRecord, number>;
  palettePreviews: PaletcamDexieTable<PalettePreviewRecord, [number, PalettePreviewVariant]>;
  paletteStorageMetadata: PaletcamDexieTable<PaletteStorageMetadataRecord, string>;
  communityDeleteOutbox: PaletcamDexieTable<CommunityDeleteOutboxRecord, string>;
  paletteImportStaging: PaletcamDexieTable<PaletteImportStagingRecord, [string, number]>;
  backupTombstones: PaletcamDexieTable<BackupTombstoneRecord, string>;
}

interface CapacitorLike {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

interface GlobalThis {
  Capacitor?: CapacitorLike;
  __paletcamAppSettingsStore__?: AppSettingsStore;
}

interface Navigator {
  standalone?: boolean;
}

// ---------------------------------------------------------------------------
//  Build-time injected globals (replaced via bundler `define`)
// ---------------------------------------------------------------------------

declare const __COMMUNITY_BASE_URL__: string;
declare const __PALETCAM_LOG_API_BASE_URL__: string;
declare const __PALETCAM_BACKUP_API_BASE_URL__: string;
declare const __PALETCAM_DEPLOY_BRANCH__: string;
declare const __PALETCAM_DEBUG_TOOLS__: boolean;
declare const __PALETCAM_BUILD_ARTIFACT__: boolean;
declare const __APP_VERSION__: string;
declare const __COMMIT_HASH__: string;

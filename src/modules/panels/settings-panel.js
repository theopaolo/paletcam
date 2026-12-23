import { html, LitElement } from "lit";
import { subscribeLocaleChange, t } from "../../i18n.js";
import { shouldShowPanelFormVersion } from "../../config.js";
import { mountSettingsPanel } from "./settings-panel-controller.js";
import { createSettingsBackupOperationCoordinator } from "./settings-backup-operation.js";
import { initLoginUi } from "../../login-ui.js";
import { initBackupUi } from "../../backup-ui.js";
import { initDeleteAccountUi } from "../../delete-account-ui.js";

// Samples from color-name-list/bestof. Keep the full list lazy until a catch needs it.
// Each trio ends with a dark swatch for light lettering.
const creditPalettes = [
  [
    ["Buttered Popcorn", "#fff0a4"],
    ["Magic Potion", "#ff4466"],
    ["After Midnight", "#38393f"],
  ],
  [
    ["Cotton Candy", "#ffbcd9"],
    ["Mint to Be", "#98ff97"],
    ["Deep Lagoon", "#005a6f"],
  ],
  [
    ["Laser Lemon", "#ffff66"],
    ["Alien Abduction", "#0cff0c"],
    ["Cosmic Explorer", "#551155"],
  ],
  [
    ["Fizzy Peach", "#f7bc5c"],
    ["Gummy Dolphins", "#06a9ca"],
    ["Magic Ink", "#0247fe"],
  ],
];

class SettingsPanel extends LitElement {
  constructor() {
    super();
    this.creditPaletteIndex = 0;
    this.backupOperations = createSettingsBackupOperationCoordinator();
  }

  createRenderRoot() {
    return this;
  }

  firstUpdated() {
    this.mountControllers();
    this.unsubscribeLocaleChange = subscribeLocaleChange(() => {
      // Lit updates the translated strings in place. Keep the active tab,
      // pending sign-in and newly issued backup code alive across the change.
      this.requestUpdate();
    });
  }

  mountControllers() {
    this.cleanupSettingsPanel = mountSettingsPanel({
      root: this,
      toggleButton: document.querySelector(".btn-open-settings"),
      backupOperations: this.backupOperations,
    });
    this.cleanupLoginUi = initLoginUi(this);
    this.cleanupBackupUi = initBackupUi(this);
    this.cleanupDeleteAccountUi = initDeleteAccountUi();
  }

  cleanupControllers() {
    this.cleanupSettingsPanel?.();
    this.cleanupSettingsPanel = null;
    this.cleanupLoginUi?.();
    this.cleanupLoginUi = null;
    this.cleanupBackupUi?.();
    this.cleanupBackupUi = null;
    this.cleanupDeleteAccountUi?.();
    this.cleanupDeleteAccountUi = null;
  }

  disconnectedCallback() {
    this.cleanupControllers();
    this.unsubscribeLocaleChange?.();
    this.backupOperations.destroy();
    super.disconnectedCallback();
  }

  render() {
    return html`
      <section
        class="settings-drawer"
        id="settingsDrawer"
        aria-label=${t("settings.drawerAria")}
        aria-hidden="true"
        hidden
      >
        <div class="settings-drawer-tabs" role="tablist" aria-label=${t("settings.tabsAria")}>
          <button
            class="settings-drawer-tab"
            id="settingsTabLogin"
            type="button"
            role="tab"
            aria-controls="settingsPanelLogin"
            aria-selected="true"
            data-settings-tab="login"
            tabindex="0"
          >
            <svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M172,120a44,44,0,1,1-44-44A44,44,0,0,1,172,120Zm60-64V200a16,16,0,0,1-16,16H40a16,16,0,0,1-16-16V56A16,16,0,0,1,40,40H216A16,16,0,0,1,232,56ZM216,200V56H40V200H54.68a80,80,0,0,1,29.41-34.84,4,4,0,0,1,4.83.31,59.82,59.82,0,0,0,78.16,0,4,4,0,0,1,4.83-.31A80,80,0,0,1,201.32,200H216Z"/></svg>
            <span class="settings-drawer-tab-label">${t("settings.tab.login")}</span>
          </button>
          <button
            class="settings-drawer-tab"
            id="settingsTabLanguage"
            type="button"
            role="tab"
            aria-controls="settingsPanelLanguage"
            aria-selected="false"
            data-settings-tab="language"
            tabindex="-1"
          >
            <svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M247.15,212.42l-56-112a8,8,0,0,0-14.31,0l-21.71,43.43A88,88,0,0,1,108,126.93,103.65,103.65,0,0,0,135.69,64H160a8,8,0,0,0,0-16H104V32a8,8,0,0,0-16,0V48H32a8,8,0,0,0,0,16h87.63A87.76,87.76,0,0,1,96,116.35a87.74,87.74,0,0,1-19-31,8,8,0,1,0-15.08,5.34A103.63,103.63,0,0,0,84,127a87.55,87.55,0,0,1-52,17,8,8,0,0,0,0,16,103.46,103.46,0,0,0,64-22.08,104.18,104.18,0,0,0,51.44,21.31l-26.6,53.19a8,8,0,0,0,14.31,7.16L148.94,192h70.11l13.79,27.58A8,8,0,0,0,240,224a8,8,0,0,0,7.15-11.58ZM156.94,176,184,121.89,211.05,176Z"/></svg>
            <span class="settings-drawer-tab-label">${t("settings.tab.language")}</span>
          </button>
          <button
            class="settings-drawer-tab"
            id="settingsTabData"
            type="button"
            role="tab"
            aria-controls="settingsPanelData"
            aria-selected="false"
            data-settings-tab="data"
            tabindex="-1"
          >
            <svg width="14" height="14" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><path d="M128,24C74.17,24,32,48.6,32,80v96c0,31.4,42.17,56,96,56s96-24.6,96-56V80C224,48.6,181.83,24,128,24Zm80,104c0,9.62-7.88,19.43-21.61,26.92C170.93,163.35,150.19,168,128,168s-42.93-4.65-58.39-13.08C55.88,147.43,48,137.62,48,128V111.36c17.06,15,46.23,24.64,80,24.64s62.94-9.68,80-24.64Zm-21.61,74.92C170.93,211.35,150.19,216,128,216s-42.93-4.65-58.39-13.08C55.88,195.43,48,185.62,48,176V159.36c17.06,15,46.23,24.64,80,24.64s62.94-9.68,80-24.64V176C208,185.62,200.12,195.43,186.39,202.92Z"/></svg>
            <span class="settings-drawer-tab-label">${t("settings.tab.data")}</span>
          </button>
          <button
            class="settings-drawer-tab"
            id="settingsTabCredits"
            type="button"
            role="tab"
            aria-controls="settingsPanelCredits"
            aria-selected="false"
            data-settings-tab="credits"
            tabindex="-1"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 21C10 19 2 14 2 8a5.5 5.5 0 0 1 10-3 5.5 5.5 0 0 1 10 3c0 6-8 11-10 13Z"/>
            </svg>
            <span class="settings-drawer-tab-label">${t("settings.tab.credits")}</span>
          </button>
        </div>

        <div class="settings-drawer-panels">

          <!-- Login Tab Panel -->
          <div
            class="settings-drawer-panel"
            id="settingsPanelLogin"
            role="tabpanel"
            aria-labelledby="settingsTabLogin"
            data-settings-tabpanel="login"
          >
            <section class="settings-section settings-account">
              <h2>${t("login.sectionTitle")}</h2>
              <p id="communityAccountState" class="settings-login-status" role="status" hidden></p>

              <div class="panel-form-field" id="communityEmailField">
                <p>${t("login.intro")}</p>
                <label for="communityEmailInput">${t("login.emailLabel")}</label>
                <input
                  class="panel-form-text-input"
                  id="communityEmailInput"
                  type="email"
                  maxlength="320"
                  autocomplete="email"
                  autocapitalize="none"
                  spellcheck="false"
                  placeholder=${t("login.emailPlaceholder")}
                />
                <label class="panel-form-checkbox panel-form-checkbox--terms" for="communityTermsCheckbox">
                  <input
                    class="panel-form-checkbox-input"
                    id="communityTermsCheckbox"
                    type="checkbox"
                  />
                  <span class="panel-form-checkbox-box" aria-hidden="true"></span>
                  <span class="panel-form-checkbox-label">
                    ${t("login.terms.accept")}
                    <a
                      id="communityTermsLink"
                      href="#"
                      target="_blank"
                      rel="noopener noreferrer"
                    >${t("login.terms.link")}</a>
                  </span>
                </label>
                <button
                  class="settings-action-button settings-primary"
                  id="communityRequestCodeButton"
                  type="button"
                  aria-disabled="true"
                >
                  ${t("login.requestCode")}
                </button>
              </div>

              <div class="panel-form-field" id="communityCodeField" hidden>
                <p id="communityCodeRecipient"></p>
                <label for="communityCodeInput">${t("login.codeLabel")}</label>
                <input
                  class="panel-form-text-input"
                  id="communityCodeInput"
                  type="text"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  aria-describedby="communityCodeRecipient"
                  maxlength="32"
                  placeholder=${t("login.codePlaceholder")}
                />
                <button
                  class="settings-action-button settings-primary"
                  id="communityVerifyCodeButton"
                  type="button"
                >
                  ${t("login.verifyCode")}
                </button>
                <div class="settings-login-actions">
                  <button class="settings-action-button" id="communityResendCodeButton" type="button">
                    ${t("login.resendCode")}
                  </button>
                  <button class="settings-action-button" id="communityChangeEmailButton" type="button">
                    ${t("login.changeEmail")}
                  </button>
                </div>
              </div>
              <div class="settings-login-progress" id="communityAuthProgress" aria-hidden="true"></div>
              <p class="settings-login-hint" id="communityAuthHint" role="status" hidden></p>

              <a class="settings-action-button settings-primary" id="communityMyCatchesLink" href="#" hidden>
                ${t("login.myCatches")}
              </a>
              <button class="settings-action-button" id="communityLogoutButton" type="button" hidden>
                ${t("login.logout")}
              </button>
              <button
                class="settings-action-button panel-form-danger-button"
                id="communityDeleteAccountButton"
                type="button"
                hidden
              >
                ${t("login.deleteAccount")}
              </button>
            </section>
          </div>

          <!-- Language Tab Panel -->
          <div
            class="settings-drawer-panel"
            id="settingsPanelLanguage"
            role="tabpanel"
            aria-labelledby="settingsTabLanguage"
            data-settings-tabpanel="language"
            hidden
          >
            <section class="settings-section">
              <h2 id="settingsLanguageTitle">${t("settings.language.label")}</h2>
              <p>${t("settings.language.hint")}</p>
              <div
                class="panel-form-locale-toggle"
                id="settingsLocaleToggle"
                role="group"
                aria-labelledby="settingsLanguageTitle"
              >
                ${["fr", "en"].map(
                  (locale) => html`
                    <button
                      class="panel-form-locale-option"
                      type="button"
                      lang=${locale}
                      data-locale=${locale}
                      aria-pressed="false"
                    >
                      ${t(`settings.language.option.${locale}`)}
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5">
                        <path d="M4 12l5 5L20 6" />
                      </svg>
                    </button>
                  `,
                )}
              </div>
            </section>
          </div>

          <!-- Data Tab Panel -->
          <div
            class="settings-drawer-panel"
            id="settingsPanelData"
            role="tabpanel"
            aria-labelledby="settingsTabData"
            data-settings-tabpanel="data"
            hidden
          >
            <section class="settings-section" id="settingsBackupSection">
              <div class="settings-data-heading">
                <h2>${t("settings.backup.title")}</h2>
                <p class="settings-storage-status" id="settingsBackupStatus" role="status"></p>
              </div>
              <p id="settingsBackupProgress" hidden></p>

              <div class="settings-backup-new-code" id="settingsBackupNewCode" hidden>
                <p>${t("settings.backup.newCodeHint")}</p>
                <p class="settings-backup-code" id="settingsBackupNewCodeValue"></p>
              </div>

              <div class="panel-form-field" id="settingsBackupCreateRow">
                <p>${t("settings.backup.createHint")}</p>
                <button
                  class="settings-action-button settings-primary"
                  id="settingsBackupCreateButton"
                  type="button"
                ></button>
              </div>

              <details id="settingsBackupConnectField">
                <summary>${t("settings.backup.useCode")}</summary>
                <form class="panel-form-field" id="settingsBackupConnectForm">
                  <p id="settingsBackupCodeHint">${t("settings.backup.codeHint")}</p>
                  <label for="settingsBackupCodeInput">${t("settings.backup.codeLabel")}</label>
                  <div class="settings-backup-entry">
                    <input
                      class="panel-form-text-input"
                      id="settingsBackupCodeInput"
                      type="text"
                      aria-describedby="settingsBackupCodeHint"
                      autocomplete="off"
                      autocapitalize="none"
                      spellcheck="false"
                      placeholder=${t("settings.backup.codePlaceholder")}
                    />
                    <button
                      class="settings-action-button"
                      id="settingsBackupConnectButton"
                      type="submit"
                    ></button>
                  </div>
                </form>
              </details>

              <div class="panel-form-field" id="settingsBackupActions" hidden>
                <div class="settings-data-actions">
                  <button class="settings-action-button" id="settingsBackupNowButton" type="button">
                    ${t("settings.backup.backupNow")}
                  </button>
                  <button class="settings-action-button" id="settingsBackupCopyCodeButton" type="button">
                    ${t("settings.backup.copyCode")}
                  </button>
                </div>
                <details>
                  <summary>${t("settings.backup.manage")}</summary>
                  <div class="panel-form-field">
                    <button class="settings-action-button" id="settingsBackupDisconnectButton" type="button">
                      ${t("settings.backup.disconnect")}
                    </button>
                    <button
                      class="settings-action-button panel-form-danger-button"
                      id="settingsBackupDeleteAccountButton"
                      type="button"
                    >
                      ${t("settings.backup.deleteAccount")}
                    </button>
                  </div>
                </details>
              </div>
            </section>

            <section class="settings-section">
              <h2>${t("settings.data.fileTitle")}</h2>
              <p>${t("settings.data.body")}</p>
              <div class="settings-data-actions">
                <button
                  class="settings-action-button settings-export"
                  id="settingsExportButton"
                  type="button"
                ></button>
                <label
                  class="panel-form-file-label settings-action-button settings-import"
                  id="settingsImportLabel"
                >
                  <input
                    class="panel-form-file-input"
                    id="settingsImportInput"
                    type="file"
                    accept=".json"
                  />
                  <span class="panel-form-file-label-text"></span>
                </label>
              </div>
              <p class="settings-data-note" id="settingsLastBackupStatus"></p>
              <p class="settings-data-status" id="settingsDataStatus" role="status" hidden></p>
            </section>

            <section class="settings-section">
              <h2>${t("settings.data.deviceTitle")}</h2>
              <div class="settings-storage-summary">
                <p class="settings-storage-status" id="settingsStorageStatus" hidden></p>
                <p id="settingsStorageHint" hidden>${t("settings.data.storageBestEffortHint")}</p>
              </div>
              <button
                class="settings-action-button panel-form-danger-button"
                id="settingsFlushDataButton"
                type="button"
                aria-describedby="settingsFlushHint"
              >
                ${t("settings.data.flush")}
              </button>
              <p class="settings-data-note" id="settingsFlushHint">${t("settings.data.flushHint")}</p>
            </section>

            ${
              shouldShowPanelFormVersion()
                ? html`
                  <button
                    class="panel-form-version"
                    type="button"
                    aria-label=${t("settings.versionAria")}
                  >
                    v__APP_VERSION__ · __COMMIT_HASH__
                  </button>
                `
                : ""
            }
          </div>

          <div
            class="settings-drawer-panel"
            id="settingsPanelCredits"
            role="tabpanel"
            aria-labelledby="settingsTabCredits"
            data-settings-tabpanel="credits"
            hidden
          >
            <section class="settings-section">
              <div class="settings-data-heading">
                <h2>Color Names</h2>
                <a
                  class="settings-credits-site"
                  href="https://elastiq.ch/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label=${t("settings.credits.site")}
                >elastiq.ch <span aria-hidden="true">↗</span></a>
              </div>
              <p>${t("settings.credits.library")}</p>
              <button
                type="button"
                class="settings-credits-palette"
                aria-label=${t("settings.credits.next")}
                aria-describedby="settingsCreditNames"
                @click=${() => {
                  this.creditPaletteIndex = (this.creditPaletteIndex + 1) % creditPalettes.length;
                  this.requestUpdate();
                }}
              >
                <span id="settingsCreditNames" lang="en" aria-live="polite" aria-atomic="true">
                  ${creditPalettes[this.creditPaletteIndex].map(
                    ([name, hex]) => html`<span style="background-color: ${hex}">${name}</span>`,
                  )}
                </span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
                  stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 6h2c6 0 8 12 14 12h2m-3-3 3 3-3 3M3 18h2c2 0 3.5-1.5 5-3.5M14 9.5C15.5 7.5 17 6 19 6h2m-3-3 3 3-3 3"/>
                </svg>
              </button>
              <p>${t("settings.credits.thanks")}</p>
              <div class="settings-data-actions">
                <a
                  class="settings-action-button"
                  href="https://names.color.pizza/"
                  target="_blank"
                  rel="noopener noreferrer"
                >${t("settings.credits.explore")}</a>
                <a
                  class="settings-action-button"
                  href="https://github.com/meodai/color-names"
                  target="_blank"
                  rel="noopener noreferrer"
                >GitHub</a>
              </div>
            </section>
          </div>
        </div>
      </section>
    `;
  }
}

if (!customElements.get("settings-panel")) {
  customElements.define("settings-panel", SettingsPanel);
}

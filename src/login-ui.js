import {
  getCurrentCommunitySession,
  logoutCommunity,
  sendCommunityLoginOtp,
  subscribeCommunitySession,
  verifyCommunityLoginOtp,
} from "./community-service.js";
import { buildCommunityUrl } from "./config.js";
import { subscribeLocaleChange, t } from "./i18n.js";
import { clientLog } from "./modules/client-log.js";
import { formatErrorDetails } from "./modules/error-format.js";
import { showToast } from "./modules/toast-ui.js";

let pendingCommunityEmail = "";
let isCommunityAuthBusy = false;
let termsAttentionTimer = 0;

const TERMS_ATTENTION_DURATION_MS = 600;

function getCommunityAuthErrorKey(error) {
  switch (error?.code) {
    case "AUTH_EXPIRED":
      return "login.error.authExpired";
    case "MISSING_EMAIL":
      return "login.error.missingEmail";
    case "MISSING_CODE":
      return "login.error.missingCode";
    case "EMAIL_TOO_LONG":
      return "login.error.emailTooLong";
    case "CODE_TOO_LONG":
      return "login.error.codeTooLong";
    case "SESSION_CHANGED":
      return "login.error.sessionChanged";
    default:
      return "";
  }
}

function resolveCommunityAuthErrorMessage(error, fallbackMessage) {
  const apiPayloadMessage = error?.cause?.payload?.message;
  if (typeof apiPayloadMessage === "string" && apiPayloadMessage.trim()) {
    return apiPayloadMessage.trim();
  }

  const errorKey = getCommunityAuthErrorKey(error);
  if (errorKey) {
    return t(errorKey);
  }

  if (typeof error?.message === "string" && error.message.trim()) {
    return error.message.trim();
  }

  return fallbackMessage;
}

function setCommunityAuthHintMessage(communityAuthHint, message, { isError = false } = {}) {
  if (!communityAuthHint) {
    return;
  }

  if (!message) {
    communityAuthHint.hidden = true;
    communityAuthHint.textContent = "";
    communityAuthHint.classList.remove("is-error");
    return;
  }

  communityAuthHint.hidden = false;
  communityAuthHint.textContent = message;
  communityAuthHint.classList.toggle("is-error", isError);
}

function hasAcceptedCommunityTerms(refs) {
  return Boolean(refs.communityTermsCheckbox?.checked);
}

function syncRequestCodeButtonState(refs) {
  const button = refs.communityRequestCodeButton;
  if (!button) {
    return;
  }

  // Terms gating uses aria-disabled (not `disabled`) so a click still reaches
  // the handler and can draw attention to the terms checkbox.
  button.disabled = isCommunityAuthBusy;
  button.setAttribute("aria-busy", String(isCommunityAuthBusy));
  button.setAttribute("aria-disabled", String(!hasAcceptedCommunityTerms(refs)));
}

function drawAttentionToCommunityTerms(refs) {
  const termsBlock = refs.communityTermsCheckbox?.closest("label");
  if (!termsBlock) {
    return;
  }

  clearTimeout(termsAttentionTimer);
  termsBlock.classList.remove("is-attention");
  void termsBlock.offsetWidth;
  termsBlock.classList.add("is-attention");
  termsAttentionTimer = window.setTimeout(() => {
    termsBlock.classList.remove("is-attention");
  }, TERMS_ATTENTION_DURATION_MS);
}

function setCommunityAuthProgress(refs, isActive) {
  refs.communityAuthProgress?.classList.toggle("is-active", Boolean(isActive));
}

function setCommunityAuthBusy(refs, nextBusy) {
  isCommunityAuthBusy = Boolean(nextBusy);

  syncRequestCodeButtonState(refs);

  setCommunityAuthProgress(refs, isCommunityAuthBusy);
  for (const button of [
    refs.communityVerifyCodeButton,
    refs.communityResendCodeButton,
    refs.communityChangeEmailButton,
    refs.communityLogoutButton,
    refs.communityTermsCheckbox,
  ]) {
    if (button) button.disabled = isCommunityAuthBusy;
  }

  refs.communityEmailInput.readOnly = isCommunityAuthBusy;
}

function syncCommunitySessionUi(refs, session = getCurrentCommunitySession()) {
  if (!refs.communityAccountState) {
    return;
  }

  const isConnected = Boolean(session?.token);
  const sessionEmail = session?.email || session?.user?.email || "";

  if (isConnected) {
    pendingCommunityEmail = "";
    if (refs.communityEmailInput && sessionEmail) {
      refs.communityEmailInput.value = sessionEmail;
    }
    if (refs.communityCodeInput) {
      refs.communityCodeInput.value = "";
    }
    setCommunityAuthHintMessage(refs.communityAuthHint, "");
    refs.communityAccountState.textContent = sessionEmail
      ? t("login.status.connectedWithEmail", { email: sessionEmail })
      : t("login.status.connected");
  } else {
    refs.communityAccountState.textContent = "";
  }
  refs.communityAccountState.hidden = !isConnected;
  if (refs.communityEmailField) {
    refs.communityEmailField.hidden = isConnected || Boolean(pendingCommunityEmail);
  }
  if (refs.communityCodeField) {
    refs.communityCodeField.hidden = !pendingCommunityEmail;
  }
  if (refs.communityCodeRecipient) {
    refs.communityCodeRecipient.textContent = pendingCommunityEmail
      ? t("login.hint.codeSent", { email: pendingCommunityEmail })
      : "";
  }

  if (refs.communityLogoutButton) {
    refs.communityLogoutButton.hidden = !isConnected;
  }

  if (refs.communityMyCatchesLink) {
    refs.communityMyCatchesLink.hidden = !isConnected;
  }

  if (refs.communityDeleteAccountButton) {
    refs.communityDeleteAccountButton.hidden = !isConnected;
  }
}

async function requestCommunityCode(refs) {
  if (isCommunityAuthBusy) {
    return;
  }

  if (!hasAcceptedCommunityTerms(refs)) {
    drawAttentionToCommunityTerms(refs);
    refs.communityTermsCheckbox?.focus();
    return;
  }

  const rawEmail = pendingCommunityEmail || refs.communityEmailInput?.value?.trim();
  if (!rawEmail || refs.communityEmailInput.validity.typeMismatch) {
    setCommunityAuthHintMessage(
      refs.communityAuthHint,
      t(rawEmail ? "login.hint.invalidEmail" : "login.hint.enterEmail"),
      { isError: true },
    );
    refs.communityEmailInput.focus();
    return;
  }

  setCommunityAuthBusy(refs, true);
  setCommunityAuthHintMessage(refs.communityAuthHint, "");

  try {
    pendingCommunityEmail = await sendCommunityLoginOtp(rawEmail, { signal: refs.requestSignal });
    if (refs.communityEmailInput) {
      refs.communityEmailInput.value = pendingCommunityEmail;
    }

    refs.communityCodeInput.value = "";
    syncCommunitySessionUi(refs);
    refs.communityCodeInput.focus();
    showToast(t("login.toast.codeSent"), {
      duration: 1400,
    });
  } catch (error) {
    if (error?.code === "REQUEST_CANCELLED") return;
    clientLog("Failed to send login code.", {
      failureCode: error?.code,
      errorName: error?.name ?? "Error",
      status: error?.status,
    });
    setCommunityAuthHintMessage(
      refs.communityAuthHint,
      resolveCommunityAuthErrorMessage(error, t("login.toast.codeSendFailed")),
      { isError: true },
    );
    showToast(t("login.toast.codeSendFailed"), {
      variant: "error",
      duration: 3000,
      details: formatErrorDetails(error),
    });
  } finally {
    setCommunityAuthBusy(refs, false);
  }
}

async function verifyCommunityCode(refs) {
  if (isCommunityAuthBusy) {
    return;
  }

  const rawEmail = pendingCommunityEmail;
  const code = refs.communityCodeInput?.value?.trim() || "";

  if (!rawEmail) {
    setCommunityAuthHintMessage(refs.communityAuthHint, t("login.hint.enterEmailBeforeCode"), {
      isError: true,
    });
    return;
  }

  if (!code) {
    setCommunityAuthHintMessage(refs.communityAuthHint, t("login.hint.enterCode"), {
      isError: true,
    });
    return;
  }

  setCommunityAuthBusy(refs, true);
  setCommunityAuthHintMessage(refs.communityAuthHint, "");

  try {
    await verifyCommunityLoginOtp({
      email: rawEmail,
      code,
      signal: refs.requestSignal,
    });
    if (refs.communityCodeInput) {
      refs.communityCodeInput.value = "";
    }
    showToast(t("login.toast.connected"), {
      duration: 1400,
    });
    syncCommunitySessionUi(refs);
    refs.communityMyCatchesLink?.focus();
  } catch (error) {
    if (error?.code === "REQUEST_CANCELLED") return;
    clientLog("Failed to verify login code.", {
      failureCode: error?.code,
      errorName: error?.name ?? "Error",
      status: error?.status,
    });
    setCommunityAuthHintMessage(
      refs.communityAuthHint,
      resolveCommunityAuthErrorMessage(error, t("login.toast.invalidCode")),
      { isError: true },
    );
    showToast(t("login.toast.invalidCode"), {
      variant: "error",
      duration: 3000,
      details: formatErrorDetails(error),
    });
  } finally {
    setCommunityAuthBusy(refs, false);
  }
}

function disconnectCommunityAccount(refs) {
  const durableLogoutComplete = logoutCommunity();
  pendingCommunityEmail = "";
  if (refs.communityCodeInput) {
    refs.communityCodeInput.value = "";
  }
  setCommunityAuthHintMessage(
    refs.communityAuthHint,
    t(durableLogoutComplete ? "login.hint.loggedOut" : "login.hint.logoutStorageFailed"),
    { isError: !durableLogoutComplete },
  );
  showToast(t(durableLogoutComplete ? "login.toast.loggedOut" : "login.toast.logoutFailed"), {
    variant: durableLogoutComplete ? "default" : "error",
    duration: durableLogoutComplete ? 1400 : 3000,
  });
  syncCommunitySessionUi(refs);
}

export function openLoginPanel() {
  document.dispatchEvent(new CustomEvent("open-settings-panel", { detail: { tab: "login" } }));
}

/** @param {Document | DocumentFragment | Element} [root] */
export function initLoginUi(root = globalThis.document) {
  const lifecycleController = new AbortController();
  const queryById = (id) => root?.querySelector?.(`#${id}`) ?? null;
  const communityAccountState = queryById("communityAccountState");
  const communityEmailField = queryById("communityEmailField");
  const communityEmailInput = /** @type {HTMLInputElement | null} */ (
    queryById("communityEmailInput")
  );
  const communityRequestCodeButton = /** @type {HTMLButtonElement | null} */ (
    queryById("communityRequestCodeButton")
  );
  const communityTermsCheckbox = /** @type {HTMLInputElement | null} */ (
    queryById("communityTermsCheckbox")
  );
  const communityTermsLink = /** @type {HTMLAnchorElement | null} */ (
    queryById("communityTermsLink")
  );
  const communityAuthHint = queryById("communityAuthHint");
  const communityAuthProgress = queryById("communityAuthProgress");
  const communityCodeField = queryById("communityCodeField");
  const communityCodeInput = /** @type {HTMLInputElement | null} */ (
    queryById("communityCodeInput")
  );
  const communityVerifyCodeButton = /** @type {HTMLButtonElement | null} */ (
    queryById("communityVerifyCodeButton")
  );
  const communityLogoutButton = /** @type {HTMLButtonElement | null} */ (
    queryById("communityLogoutButton")
  );
  const communityMyCatchesLink = /** @type {HTMLAnchorElement | null} */ (
    queryById("communityMyCatchesLink")
  );
  const communityDeleteAccountButton = /** @type {HTMLButtonElement | null} */ (
    queryById("communityDeleteAccountButton")
  );

  if (communityMyCatchesLink) communityMyCatchesLink.href = buildCommunityUrl("/my/catches");
  if (communityTermsLink) communityTermsLink.href = buildCommunityUrl("/terms");

  const refs = {
    communityAccountState,
    communityEmailField,
    communityEmailInput,
    communityRequestCodeButton,
    communityTermsCheckbox,
    communityAuthHint,
    communityAuthProgress,
    communityCodeField,
    communityCodeRecipient: queryById("communityCodeRecipient"),
    communityResendCodeButton: queryById("communityResendCodeButton"),
    communityChangeEmailButton: queryById("communityChangeEmailButton"),
    communityCodeInput,
    communityVerifyCodeButton,
    communityLogoutButton,
    communityMyCatchesLink,
    communityDeleteAccountButton,
    requestSignal: lifecycleController.signal,
  };

  const unsubscribeLocale = subscribeLocaleChange(() => {
    setCommunityAuthHintMessage(communityAuthHint, "");
    syncCommunitySessionUi(refs);
  });

  if (
    !communityEmailInput ||
    !communityRequestCodeButton ||
    !communityCodeInput ||
    !communityVerifyCodeButton
  ) {
    lifecycleController.abort();
    unsubscribeLocale();
    return () => {};
  }

  syncRequestCodeButtonState(refs);
  communityTermsCheckbox?.addEventListener(
    "change",
    () => {
      syncRequestCodeButtonState(refs);
    },
    { signal: lifecycleController.signal },
  );

  for (const button of [communityRequestCodeButton, refs.communityResendCodeButton]) {
    button?.addEventListener("click", () => void requestCommunityCode(refs), {
      signal: lifecycleController.signal,
    });
  }

  refs.communityChangeEmailButton?.addEventListener(
    "click",
    () => {
      pendingCommunityEmail = "";
      communityCodeInput.value = "";
      setCommunityAuthHintMessage(communityAuthHint, "");
      syncCommunitySessionUi(refs);
      communityEmailInput.focus();
    },
    { signal: lifecycleController.signal },
  );

  communityVerifyCodeButton.addEventListener(
    "click",
    () => {
      void verifyCommunityCode(refs);
    },
    { signal: lifecycleController.signal },
  );

  communityLogoutButton?.addEventListener(
    "click",
    () => {
      disconnectCommunityAccount(refs);
      communityEmailInput.focus();
    },
    { signal: lifecycleController.signal },
  );

  communityEmailInput.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter") {
        return;
      }

      event.preventDefault();
      void requestCommunityCode(refs);
    },
    { signal: lifecycleController.signal },
  );

  communityCodeInput.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter") {
        return;
      }

      event.preventDefault();
      void verifyCommunityCode(refs);
    },
    { signal: lifecycleController.signal },
  );

  const unsubscribeSession = subscribeCommunitySession((session) =>
    syncCommunitySessionUi(refs, session),
  );
  syncCommunitySessionUi(refs);

  return () => {
    clearTimeout(termsAttentionTimer);
    lifecycleController.abort();
    unsubscribeLocale();
    unsubscribeSession();
  };
}

/**
 * Every LinkedIn selector in the project lives here, so a UI change is a
 * one-file fix rather than an archaeology expedition.
 *
 * Ordering within each array matters: entries are tried in sequence and the
 * first match wins. The convention is
 *
 *    1. role / aria-label / stable data-* attributes   (survive redesigns)
 *    2. semantic class fragments                        (survive minor tweaks)
 *    3. generated LinkedIn classnames                   (break often)
 *
 * The originals in the draft leaned entirely on tier 3 — `.reusable-search__
 * result-container`, `.pv-entity__position-group-pager` and friends — several
 * of which LinkedIn has already retired.
 */

export const S = {
  nav: {
    globalNav: ["nav.global-nav", "#global-nav", "header.global-nav"],
    meMenu: ['button[data-control-name="nav.settings"]', 'img.global-nav__me-photo'],
  },

  auth: {
    usernameInput: ["#username", 'input[name="session_key"]', 'input[autocomplete="username"]'],
    passwordInput: ["#password", 'input[name="session_password"]', 'input[type="password"]'],
    submitButton: [
      'button[type="submit"][aria-label*="sign in" i]',
      'button[data-litms-control-urn="login-submit"]',
      'button[type="submit"]',
    ],
    errorMessage: ["#error-for-password", ".form__label--error", '[role="alert"]'],
  },

  connect: {
    /** Top-card action buttons. `Connect` is often demoted into `More`. */
    connectButton: [
      'main button[aria-label^="Invite"]',
      'main button:has-text("Connect")',
      '.pvs-profile-actions button:has-text("Connect")',
    ],
    moreButton: [
      'main button[aria-label="More actions"]',
      'main button:has-text("More")',
      ".artdeco-dropdown__trigger",
    ],
    /** Inside the More dropdown the entry is a div[role=button], not a button. */
    connectInDropdown: [
      '.artdeco-dropdown__content div[aria-label^="Invite"]',
      '.artdeco-dropdown__content [role="button"]:has-text("Connect")',
      'div[aria-label^="Invite"]',
    ],
    pendingIndicator: [
      'main button[aria-label*="Pending" i]',
      'main button:has-text("Pending")',
    ],
    addNoteButton: ['button[aria-label="Add a note"]', 'button:has-text("Add a note")'],
    noteTextarea: ["#custom-message", 'textarea[name="message"]', 'textarea#custom-message'],
    sendButton: [
      'button[aria-label="Send invitation"]',
      'button[aria-label="Send now"]',
      '.artdeco-modal button:has-text("Send")',
      'button:has-text("Send without a note")',
    ],
    modal: [".artdeco-modal", '[role="dialog"]'],
    dismissModal: ['button[aria-label="Dismiss"]', ".artdeco-modal__dismiss"],
  },

  post: {
    commentButton: [
      'button[aria-label^="Comment"]',
      'button:has-text("Comment")',
      ".comment-button",
    ],
    /** LinkedIn uses a Quill contenteditable, never a real <textarea>. */
    commentEditor: [
      ".comments-comment-box .ql-editor[contenteditable='true']",
      "div.ql-editor[contenteditable='true']",
      '[role="textbox"][contenteditable="true"]',
    ],
    commentSubmit: [
      "button.comments-comment-box__submit-button",
      'button[aria-label="Add a comment"]',
      ".comments-comment-box button:has-text('Comment')",
      "button.comments-comment-box__submit-button--cr",
    ],
    shareBoxTrigger: [
      "button.share-box-feed-entry__trigger",
      'button:has-text("Start a post")',
      '[aria-label="Create a post"]',
    ],
    shareEditor: [
      ".share-creation-state__text-editor .ql-editor",
      "div.ql-editor[contenteditable='true']",
      '[role="textbox"][contenteditable="true"]',
    ],
    sharePostButton: [
      ".share-actions__primary-action",
      'button:has-text("Post")',
      '[aria-label="Post"]',
    ],
    addPhotoButton: ['button[aria-label*="photo" i]', 'button:has-text("Photo")'],
    fileInput: ['input[type="file"]'],
    photoDoneButton: ['button:has-text("Done")', ".share-box-footer__primary-btn"],
    /** Feed post containers. data-urn is the most durable handle here. */
    feedPost: [
      "div.feed-shared-update-v2[data-urn]",
      "div[data-urn^='urn:li:activity']",
      ".occludable-update[data-urn]",
    ],
  },

  search: {
    resultItem: [
      "div[data-view-name='search-entity-result-universal-template']",
      "li.reusable-search__result-container",
      ".search-results-container li.artdeco-list__item",
    ],
    resultLink: ['a[href*="/in/"]'],
    nextPage: ['button[aria-label="Next"]', ".artdeco-pagination__button--next"],
  },

  profile: {
    topCardName: ["main h1", ".text-heading-xlarge", "h1.inline"],
    topCardHeadline: [
      "main .text-body-medium.break-words",
      ".pv-text-details__left-panel .text-body-medium",
    ],
    topCardLocation: [
      "main .text-body-small.inline.t-black--light.break-words",
      ".pv-text-details__left-panel .text-body-small",
    ],
    photo: [
      "main img.pv-top-card-profile-picture__image",
      'main img[class*="profile-picture"]',
      'button[aria-label*="profile photo" i] img',
    ],
    banner: [
      "main .profile-background-image img",
      'main img[class*="background-image"]',
      ".live-video-hero-header__background-image",
    ],
    aboutSection: ["section:has(div#about)", "#about ~ * .inline-show-more-text"],
    experienceSection: ["section:has(div#experience)"],
    educationSection: ["section:has(div#education)"],
    skillsSection: ["section:has(div#skills)"],
    /** Generic list rows used inside every profile section. */
    sectionListItem: ["li.artdeco-list__item", ".pvs-list__paged-list-item"],
    showMoreText: ['button:has-text("see more")', ".inline-show-more-text__button"],

    editIntroButton: [
      'main button[aria-label="Edit intro"]',
      'button[aria-label*="Edit intro" i]',
    ],
    editAboutButton: [
      'button[aria-label="Edit about"]',
      'section:has(div#about) button[aria-label*="Edit" i]',
    ],
    headlineField: [
      'input[id*="headline" i]',
      'textarea[id*="headline" i]',
      '.artdeco-modal input[name="headline"]',
    ],
    aboutField: [
      '.artdeco-modal textarea[id*="summary" i]',
      '.artdeco-modal textarea',
      '.artdeco-modal .ql-editor[contenteditable="true"]',
    ],
    locationField: ['input[id*="city" i]', 'input[id*="location" i]'],
    saveButton: [
      '.artdeco-modal button:has-text("Save")',
      'button[aria-label="Save"]',
      ".artdeco-modal__actionbar button.artdeco-button--primary",
    ],
  },

  network: {
    suggestionCard: [
      "div[data-view-name='cohort-card']",
      ".discover-entity-type-card",
      ".mn-connection-card",
    ],
  },
} as const;

/** URL fragments that mean LinkedIn has interrupted us. */
export const INTERRUPT_URLS = [
  "/checkpoint/",
  "/authwall",
  "/uas/login",
  "/login",
  "/challenge",
] as const;

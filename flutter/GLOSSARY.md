# Flutter client

The phone client of GitPulse. It reads one GitPulse backend and keeps installation choices on the device.

## Installation

**Device Preferences**:
The language, appearance, Followed Repository View, and Timeline Cache Retention Window chosen for one Flutter app installation, shared across its accounts and backends. These choices survive sign-out, cache clearing, and account or backend changes, apply before the backend can be reached, and are independent of another installation's choices.
_Avoid_: account settings, presentation preferences when referring to these installation choices

## Timeline

**Timeline Cache Retention Window**:
The rolling publication-time interval for which a Flutter installation retains Release Timeline history for later reuse. It is held by the installation, alongside its language and appearance, so it applies to every account the installation signs in to and can be changed offline; it expresses eligibility for retention, not completeness of the retained history.
_Avoid_: request age, account setting, cached-at window when referring to this publication-time interval

**Saved Visible Timeline**:
The most recently saved Release Timeline window exposed by the Flutter application before user display filters, available for offline reading. It excludes retained history disconnected from that window.
_Avoid_: all cached history, per-request snapshot

**Saved Timeline Timestamp**:
The moment a Flutter installation last wrote its Saved Visible Timeline. It states how old the history an offline reader is looking at is, and is separate from the account's Timeline Refresh Baseline, which is when the account last refreshed.
_Avoid_: last refresh time, Timeline Refresh Baseline when referring to the saved copy

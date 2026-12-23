export function ScheduledIcon() {
  return (
    <svg
      className="scheduled-icon"
      viewBox="0 0 16 16"
      role="img"
      aria-label="Scheduled departure"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="8" cy="8" r="6" />
      <path d="M8 4.5v3.8l2.4 1.5" />
    </svg>
  );
}

export function DirectionIcon() {
  return (
    <svg
      className="route-direction-icon"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <path
        d="M12.9 3.1a6.93 6.93 0 0 1 0 9.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CautionIcon() {
  return (
    <svg className="alert-status-icon" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6.95 2.3a1.2 1.2 0 0 1 2.1 0l5.75 10.25a1.15 1.15 0 0 1-1 1.7H2.2a1.15 1.15 0 0 1-1-1.7Z"
        fill="var(--badge-fill, var(--screen))"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path
        d="M8 5.5v3.35"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="8" cy="11.25" r=".85" fill="currentColor" />
    </svg>
  );
}

export function InfoIcon() {
  return (
    <svg
      className="alert-status-icon alert-info-icon"
      viewBox="0 0 16 16"
      aria-hidden="true"
    >
      <circle
        cx="8"
        cy="8"
        r="6.5"
        fill="var(--badge-fill, var(--screen))"
        stroke="currentColor"
        strokeOpacity=".68"
        strokeWidth="1.25"
      />
      <circle cx="8" cy="4.8" r=".8" fill="currentColor" fillOpacity=".68" />
      <path
        d="M8 7.1v4.3"
        stroke="currentColor"
        strokeOpacity=".68"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

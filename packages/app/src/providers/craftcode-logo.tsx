export function CraftCodeLogo(props: { class?: string }) {
  return (
    <svg
      data-component="craftcode-logo"
      aria-hidden="true"
      class={props.class}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M18 7 6 24l12 17"
        stroke="var(--icon-base)"
        stroke-width="5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <path d="M29 5 19 43" stroke="var(--icon-weak-base)" stroke-width="5" stroke-linecap="round" />
      <path
        d="M30 7l12 17-12 17"
        stroke="var(--icon-strong-base)"
        stroke-width="5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  )
}

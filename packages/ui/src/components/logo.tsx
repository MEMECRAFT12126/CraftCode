import { type ComponentProps } from "solid-js"

const brand = "#f4a15b"

const ink = "#181714"

export const Mark = (props: { class?: string }) => {
  return (
    <svg
      data-component="logo-mark"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="11" fill={brand} />
      <path d="M13 13 7 24l6 11" stroke={ink} stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M20 35h9" stroke={ink} stroke-width="3.5" stroke-linecap="round" />
      <path
        d="M31 9c.9 3.4 2.6 4.9 5.9 5.8-3.3.9-5 2.4-5.9 5.8-.9-3.4-2.6-4.9-5.9-5.8 3.3-.9 5-2.4 5.9-5.8Z"
        fill={ink}
      />
    </svg>
  )
}

export const Splash = (props: Pick<ComponentProps<"svg">, "ref" | "class">) => {
  return (
    <svg
      ref={props.ref}
      data-component="logo-splash"
      classList={{ [props.class ?? ""]: !!props.class }}
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect width="48" height="48" rx="11" fill={brand} />
      <path d="M13 13 7 24l6 11" stroke={ink} stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M20 35h9" stroke={ink} stroke-width="3.5" stroke-linecap="round" />
      <path
        d="M31 9c.9 3.4 2.6 4.9 5.9 5.8-3.3.9-5 2.4-5.9 5.8-.9-3.4-2.6-4.9-5.9-5.8 3.3-.9 5-2.4 5.9-5.8Z"
        fill={ink}
      />
    </svg>
  )
}

export const Logo = (props: { class?: string }) => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 210 42"
      fill="none"
      classList={{ [props.class ?? ""]: !!props.class }}
      role="img"
      aria-label="CraftCode"
    >
      <rect width="42" height="42" rx="10" fill={brand} />
      <path d="M12 12 7 21l5 9" stroke={ink} stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M18 31h8" stroke={ink} stroke-width="3.5" stroke-linecap="round" />
      <path d="M27 8c.8 3 2.3 4.3 5.2 5.1-2.9.8-4.4 2.1-5.2 5.1-.8-3-2.3-4.3-5.2-5.1 2.9-.8 4.4-2.1 5.2-5.1Z" fill={ink} />
      <text x="52" y="29" font-family="var(--font-family-sans)" font-size="25" font-weight="650" letter-spacing="-0.01em">
        <tspan fill="currentColor">Craft</tspan>
        <tspan fill={brand}>Code</tspan>
      </text>
    </svg>
  )
}
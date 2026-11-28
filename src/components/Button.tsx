// Light mode gets a pale fill so a button never reads as plain text.
type ButtonProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'className'>

export default function Button({ children, ...props }: ButtonProps) {
  return (
    <button
      className="
        rounded-full
        bg-purple-100
        text-purple-950
        hover:bg-pink-100
        focus:outline-none
        focus-visible:ring-2
        focus-visible:ring-pink-300
        disabled:opacity-50
        dark:text-inherit
        dark:bg-purple-950
        px-4
        py-2
        font-semibold
        no-underline
        transition
        dark:hover:bg-pink-800
        dark:focus:bg-pink-800
        dark:hover:drop-shadow-glow
        dark:focus:drop-shadow-glow
      "
      {...props}
    >
      {children}
    </button>

  )
}


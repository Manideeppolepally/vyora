import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, X } from 'lucide-react'
import { type Data, type Routine, type User } from '../core/model'
export type Edit = (
  change: (d: Data) => void,
  atomic?: boolean,
) => Promise<boolean>
type State = {
  d: Data
  user: User
  edit: Edit
  go: (path: string) => void
  route: string
  part: string
  start: (r: Routine, day?: number | null) => void
  logout: () => Promise<void>
  update: (u: User) => void
  message: (text: string) => void
}
export const Context = createContext<State>(null!)
export function useGym() {
  return useContext(Context)
}
export function Brand() {
  return (
    <span className="brand">
      <img width="36" height="36" src="/logo.svg" alt="" />
      vyora
    </span>
  )
}
export function Modal({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <header className="row">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      <div className="stack">{children}</div>
    </dialog>
  )
}
export function Title({
  title,
  sub,
  children,
}: {
  title: string
  sub?: string
  children?: React.ReactNode
}) {
  return (
    <header className="row">
      <div>
        {sub && <small>{sub}</small>}
        <h1>
          {title}
          <em>.</em>
        </h1>
      </div>
      {children}
    </header>
  )
}
export function Password({
  name = 'password',
  label = 'Password',
  current = false,
}: {
  name?: string
  label?: string
  current?: boolean
}) {
  const [visible, set] = useState(false)
  return (
    <label>
      {label}
      <span className="field">
        <input
          required
          name={name}
          type={visible ? 'text' : 'password'}
          placeholder={
            current ? 'Enter your password' : 'At least 10 characters'
          }
          minLength={10}
          maxLength={128}
          autoComplete={current ? 'current-password' : 'new-password'}
        />
        <button
          type="button"
          aria-label={visible ? 'Hide password' : 'Show password'}
          onClick={() => set(!visible)}
        >
          {visible ? <EyeOff /> : <Eye />}
        </button>
      </span>
    </label>
  )
}
export function Username() {
  return (
    <label>
      Username
      <input
        required
        name="username"
        placeholder="Enter your username"
        autoCapitalize="none"
        autoComplete="username"
        minLength={3}
        maxLength={32}
      />
    </label>
  )
}
export function formData(e: React.FormEvent<HTMLFormElement>) {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget)) as Record<
    string,
    string
  >
}
export const errorText = (e: unknown) =>
  e instanceof Error && e.name === 'Error'
    ? e.message
    : 'Check the details and try again.'
export function Photo({
  src,
  alt = '',
  fallback = '/photos/feature.webp',
}: {
  src: string
  alt?: string
  fallback?: string
}) {
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={(e) => {
        if (!e.currentTarget.src.endsWith(fallback))
          e.currentTarget.src = fallback
      }}
    />
  )
}

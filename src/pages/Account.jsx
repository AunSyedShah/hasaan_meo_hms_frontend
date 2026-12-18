import { Formik, Form, Field, ErrorMessage } from 'formik'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import api, { useSession } from '../api'

export function Account({ register = false }) {
  const [params] = useSearchParams()
  const next = params.get('next')
  const safeNext = next && /^\/(?:book|stays|staff|profile|notifications|maintenance|chat)(?:[/?]|$)/.test(next) ? next : ''
  const destination = safeNext || '/account-home'
  const alternate = (register ? '/sign-in' : '/register') + (safeNext ? '?' + new URLSearchParams({ next: safeNext }) : '')
  const navigate = useNavigate()
  const token = useSession(state => state.token)
  const signIn = useSession(state => state.signIn)

  if (token) return <Navigate to={destination} replace />

  return (
    <section className="shell narrow page">
      <div className="paper">
        <h1>{register ? 'Create an account' : 'Welcome back'}</h1>
        <p className="section-copy">{register ? 'Create your account to book and manage stays.' : 'Sign in to book a room or view your reservations.'}</p>
        <Formik
          initialValues={{ fullName: '', identifier: '', password: '' }}
          onSubmit={async ({ fullName, identifier, password }, { setStatus }) => {
            setStatus('')
            try {
              const data = register ? await api.post('/auth/register', { email: identifier.trim(), fullName: fullName.trim(), password }) :
                await api.post('/auth/login', { identifier: identifier.trim(), password })
              signIn(data)
              navigate(data.mustChangePassword ? '/change-password' : destination, { replace: true })
            } catch (error) {
              setStatus(error.message)
            }
          }}>
          {({ status, isSubmitting }) => (
            <Form className="stack">
              {register && (
                <label>Full name
                  <Field name="fullName" autoComplete="name" required validate={value => !value.trim() ? 'Enter your full name.' : undefined} />
                  <ErrorMessage name="fullName" component="small" className="field-error" />
                </label>
              )}
              <label>{register ? 'Email address' : 'Email address or portal ID'}
                <Field name="identifier" type={register ? 'email' : 'text'} autoComplete={register ? 'email' : 'username'}
                  autoCapitalize="none" spellCheck={false} required />
              </label>
              <label>Password
                <Field name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'}
                  required minLength={register ? 8 : undefined} />
              </label>
              {status && <p className="message error" role="alert">{status}</p>}
              <button type="submit" className="button button-primary" disabled={isSubmitting}>
                {isSubmitting ? 'Please wait…' : register ? 'Create account' : 'Sign in'}
              </button>
            </Form>
          )}
        </Formik>
        <p className="account-switch">{register ? 'Already have an account?' : 'New to LuxuryStay?'}{' '}
          <Link className="text-link" to={alternate}>{register ? 'Sign in' : 'Create an account'}</Link>
        </p>
      </div>
    </section>
  )
}

export function ChangePassword() {
  const mustChangePassword = useSession(state => state.mustChangePassword)
  const signIn = useSession(state => state.signIn)

  if (!mustChangePassword) return <Navigate replace to="/account-home" />

  return <section className="shell narrow page">
    <div className="paper">
      <h1>Set your portal password</h1>
      <p className="section-copy">Choose a new password to open your stay. Use at least eight characters and choose a password different from the one on your printout.</p>
      <Formik initialValues={{ password: '', confirmation: '' }} onSubmit={async ({ password, confirmation }, { setStatus }) => {
        setStatus('')
        if (password !== confirmation) {
          setStatus('The passwords do not match.')
          return
        }
        try {
          signIn(await api.post('/auth/change-password', { newPassword: password }))
        } catch (error) {
          setStatus(error.message)
        }
      }}>
        {({ status, isSubmitting }) => <Form className="stack">
          <label>New password<Field name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
          <label>Confirm new password<Field name="confirmation" type="password" autoComplete="new-password" minLength={8} required /></label>
          {status && <p className="message error" role="alert">{status}</p>}
          <button type="submit" className="button button-primary" disabled={isSubmitting}>{isSubmitting ? 'Saving…' : 'Set password'}</button>
        </Form>}
      </Formik>
    </div>
  </section>
}

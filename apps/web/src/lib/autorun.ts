import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { MAX_CHARS } from './files'
import { useStore } from './store'

/** Start the page's check when the home page sent the user here to run it. */
export function useAutoRun(run: () => unknown) {
  const location = useLocation()
  const navigate = useNavigate()
  const store = useStore()
  const done = useRef(false)
  useEffect(() => {
    if (done.current || !location.state?.run) return
    done.current = true
    navigate(location.pathname + location.search, { replace: true, state: null })
    if (store.text.trim() && store.text.length <= MAX_CHARS) void run()
  })
}

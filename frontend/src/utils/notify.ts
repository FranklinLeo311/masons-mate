/**
 * API action helper: runs a request, shows a success toast and turns any failure into an
 * error toast (the shared "try / message.success / catch message.error" pattern).
 */
import { App } from 'antd'
import { useCallback } from 'react'
import { errorMessage } from '../api/client'

/** Success toast text, fixed or built from the action's result. */
export type SuccessText<T> = string | ((result: T) => string)

/** True for Ant Design form-validation rejections (the form already shows those errors inline). */
const isFormValidationError = (error: unknown) => !!(error as { errorFields?: unknown } | null)?.errorFields

/** Returns `runAction(action, success?)`: awaits the action, toasts the success text, toasts any error.
 *  Resolves to the action's result, or `undefined` when it failed. */
export function useApiAction() {
  const { message } = App.useApp()
  return useCallback(async <T,>(action: () => Promise<T>, success?: SuccessText<T>): Promise<T | undefined> => {
    try {
      const result = await action()
      if (success) message.success(typeof success === 'function' ? success(result) : success)
      return result
    } catch (error) {
      if (!isFormValidationError(error)) message.error(errorMessage(error))
      return undefined
    }
  }, [message])
}

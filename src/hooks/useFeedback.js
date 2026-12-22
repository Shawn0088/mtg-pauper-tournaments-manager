import { createContext, useContext } from 'react'

export const FeedbackContext = createContext({
  showToast: () => {},
  confirmDialog: async () => false,
})

export function useFeedback() {
  return useContext(FeedbackContext)
}

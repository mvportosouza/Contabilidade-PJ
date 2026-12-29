import { createContext, useContext } from 'react'

export const LocalVaultContext = createContext(null)

export function useLocalVaultControls() {
  return useContext(LocalVaultContext)
}

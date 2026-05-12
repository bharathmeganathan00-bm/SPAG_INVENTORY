import { createContext, useContext, useState } from 'react'

const BusinessContext = createContext(null)

export function BusinessProvider({ children }) {
  const [business, setBusiness] = useState('b2c')
  const [branch, setBranch] = useState('branch_1')
  const [inventoryLocation, setInventoryLocation] = useState('branch_1') // 'head_office' or 'branch_1'
  const toggle = () => setBusiness(b => b === 'b2c' ? 'b2b' : 'b2c')
  return (
    <BusinessContext.Provider value={{ business, setBusiness, toggle, branch, setBranch, inventoryLocation, setInventoryLocation }}>
      {children}
    </BusinessContext.Provider>
  )
}

export const useBusiness = () => useContext(BusinessContext)

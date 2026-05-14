import { useState, useEffect } from 'react'
import Modal, { ModalFooter } from './Modal'
import { fmtM } from '../lib/utils'

export default function ProductSelectionModal({ 
  open, 
  onClose, 
  onConfirm, 
  availableStock = [], 
  branch = 'branch_1',
  selectedProducts = []
}) {
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('all')
  const [cartItems, setCartItems] = useState(selectedProducts || [])
  const [expandedItems, setExpandedItems] = useState({})

  useEffect(() => {
    setCartItems(selectedProducts || [])
  }, [selectedProducts, open])

  // Get unique categories from available stock
  const categories = ['all', ...new Set(availableStock.map(s => s.category).filter(c => c))]

  // Filter stock based on search and category
  const filtered = availableStock
    .filter(s => selectedCategory === 'all' || s.category === selectedCategory)
    .filter(s => 
      s.name.toLowerCase().includes(search.toLowerCase()) ||
      (s.category && s.category.toLowerCase().includes(search.toLowerCase()))
    )

  // Check if item is already in cart
  const getCartItem = (stockId) => cartItems.find(item => item.stock_id === stockId)

  // Add/update item in cart
  const addToCart = (stock, quantity = 1) => {
    const existing = cartItems.find(item => item.stock_id === stock.id)
    if (existing) {
      const newQty = Math.min(existing.qty + quantity, stock.qty)
      setCartItems(cartItems.map(item =>
        item.stock_id === stock.id
          ? { ...item, qty: newQty, total_price: newQty * item.unit_price }
          : item
      ))
    } else {
      if (quantity > 0 && quantity <= stock.qty) {
        setCartItems([...cartItems, {
          stock_id: stock.id,
          stock_name: stock.name,
          category: stock.category,
          qty: quantity,
          unit_price: parseFloat(stock.selling_price) || 0,
          total_price: quantity * (parseFloat(stock.selling_price) || 0),
          available_qty: stock.qty
        }])
      }
    }
  }

  // Update quantity
  const updateQuantity = (stockId, newQty) => {
    const stock = availableStock.find(s => s.id === stockId)
    if (!stock || newQty < 0) return
    
    if (newQty === 0) {
      removeFromCart(stockId)
    } else if (newQty <= stock.qty) {
      setCartItems(cartItems.map(item =>
        item.stock_id === stockId
          ? { ...item, qty: newQty, total_price: newQty * item.unit_price }
          : item
      ))
    } else {
      alert(`Available stock: ${stock.qty}`)
    }
  }

  // Remove from cart
  const removeFromCart = (stockId) => {
    setCartItems(cartItems.filter(item => item.stock_id !== stockId))
  }

  const totalAmount = cartItems.reduce((sum, item) => sum + (item.total_price || 0), 0)

  if (!open) return null

  return (
    <Modal title="Select Products" onClose={onClose} size="xl">
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 max-h-[70vh] overflow-hidden">
        
        {/* Left: Available Products */}
        <div className="lg:col-span-2 border border-gray-200 rounded-lg overflow-hidden flex flex-col">
          <div className="p-3 border-b border-gray-200 bg-gray-50">
            <h3 className="font-semibold text-xs mb-2">Available Products ({availableStock.length})</h3>
            <input
              type="text"
              placeholder="Search products..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-400"
            />
            
            {/* Category Filter */}
            <div className="flex gap-2 mt-2 flex-wrap">
              {categories.map(cat => (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3 py-1 text-xs rounded-full transition-colors ${
                    selectedCategory === cat
                      ? 'bg-blue-500 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  }`}
                >
                  {cat === 'all' ? 'All Products' : cat}
                </button>
              ))}
            </div>
          </div>

          {/* Products List */}
          <div className="flex-1 overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-gray-500 text-sm">No products found</div>
            ) : (
              <div className="divide-y divide-gray-200">
                {filtered.map((stock) => {
                  const cartItem = getCartItem(stock.id)
                  const isLowStock = stock.qty < 5
                  
                  return (
                    <div key={stock.id} className="p-3 hover:bg-blue-50 transition-colors">
                      <div className="flex justify-between items-start gap-2">
                        <div className="flex-1">
                          <div className="font-medium text-sm">{stock.name}</div>
                          <div className="text-xs text-gray-600 mt-1">
                            Category: {stock.category || 'N/A'} | 
                            Stock: <span className={isLowStock ? 'text-red-600 font-semibold' : 'text-green-600'}>
                              {stock.qty}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-blue-600 mt-1">
                            {fmtM(stock.selling_price || 0)}
                          </div>
                        </div>
                        
                        {cartItem ? (
                          <div className="flex items-center gap-2 bg-blue-100 rounded-lg px-2 py-1">
                            <button
                              onClick={() => updateQuantity(stock.id, cartItem.qty - 1)}
                              className="text-blue-600 hover:text-blue-800 font-bold text-sm w-6 h-6 flex items-center justify-center"
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min="1"
                              max={stock.qty}
                              value={cartItem.qty}
                              onChange={(e) => updateQuantity(stock.id, parseInt(e.target.value) || 0)}
                              className="w-10 text-center text-sm border-0 bg-transparent font-semibold"
                            />
                            <button
                              onClick={() => updateQuantity(stock.id, cartItem.qty + 1)}
                              className="text-blue-600 hover:text-blue-800 font-bold text-sm w-6 h-6 flex items-center justify-center"
                            >
                              +
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => addToCart(stock, 1)}
                            disabled={stock.qty === 0}
                            className={`px-3 py-1 text-xs rounded-lg font-medium transition-colors ${
                              stock.qty === 0
                                ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                                : 'bg-blue-500 text-white hover:bg-blue-600'
                            }`}
                          >
                            {stock.qty === 0 ? 'Out of Stock' : 'Add'}
                          </button>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right: Shopping Cart */}
        <div className="border border-gray-200 rounded-lg bg-gray-50 flex flex-col">
          <div className="p-3 border-b border-gray-200">
            <h3 className="font-semibold text-xs">Shopping Cart ({cartItems.length})</h3>
          </div>

          {/* Cart Items */}
          <div className="flex-1 overflow-y-auto">
            {cartItems.length === 0 ? (
              <div className="p-4 text-center text-gray-500 text-sm">No items selected</div>
            ) : (
              <div className="divide-y divide-gray-200">
                {cartItems.map((item) => (
                  <div key={item.stock_id} className="p-3 hover:bg-white transition-colors">
                    <div className="flex justify-between items-start gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-xs truncate">{item.stock_name}</div>
                        <div className="text-xs text-gray-600 mt-1">{fmtM(item.unit_price)}</div>
                      </div>
                      <button
                        onClick={() => removeFromCart(item.stock_id)}
                        className="text-red-500 hover:text-red-700 font-bold text-lg leading-none"
                      >
                        ×
                      </button>
                    </div>
                    
                    <div className="flex items-center gap-2 bg-white rounded px-2 py-1 text-xs">
                      <button
                        onClick={() => updateQuantity(item.stock_id, item.qty - 1)}
                        className="text-blue-600 hover:text-blue-800 font-bold w-5 h-5 flex items-center justify-center"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min="1"
                        value={item.qty}
                        onChange={(e) => updateQuantity(item.stock_id, parseInt(e.target.value) || 0)}
                        className="w-8 text-center text-xs border-0 bg-transparent font-semibold"
                      />
                      <button
                        onClick={() => updateQuantity(item.stock_id, item.qty + 1)}
                        className="text-blue-600 hover:text-blue-800 font-bold w-5 h-5 flex items-center justify-center"
                      >
                        +
                      </button>
                      <span className="flex-1 text-right font-semibold text-xs text-blue-600">
                        {fmtM(item.total_price)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Cart Summary */}
          <div className="border-t border-gray-300 p-3 bg-white">
            <div className="text-xs font-semibold mb-3 pb-2 border-b border-gray-200">
              <div className="flex justify-between mb-1">
                <span>Items:</span>
                <span>{cartItems.reduce((sum, item) => sum + item.qty, 0)}</span>
              </div>
              <div className="flex justify-between text-blue-600">
                <span>Total:</span>
                <span>{fmtM(totalAmount)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ModalFooter>
        <button
          onClick={onClose}
          className="px-4 py-2 text-xs font-medium text-gray-700 bg-gray-200 hover:bg-gray-300 rounded-lg transition-colors"
        >
          Cancel
        </button>
        <button
          onClick={() => onConfirm(cartItems, totalAmount)}
          disabled={cartItems.length === 0}
          className={`px-4 py-2 text-xs font-medium rounded-lg transition-colors ${
            cartItems.length === 0
              ? 'bg-gray-300 text-gray-500 cursor-not-allowed'
              : 'bg-blue-600 text-white hover:bg-blue-700'
          }`}
        >
          Add to Order ({cartItems.length})
        </button>
      </ModalFooter>
    </Modal>
  )
}

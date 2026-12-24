const WORKSPACE_PATH = 'app.html'
const IMAGE_TO_3D_URL = 'https://pic2figure.com/?utm_source=chrome_ext&utm_medium=context_menu'

function openWorkspace() {
  chrome.tabs.create({ url: chrome.runtime.getURL(WORKSPACE_PATH) })
}

chrome.action.onClicked.addListener(() => {
  openWorkspace()
})

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'pic2figure-open-viewer',
      title: 'Open 3D Model Viewer & Converter (Local)',
      contexts: ['page', 'action'],
    })
    chrome.contextMenus.create({
      id: 'pic2figure-image-to-3d',
      title: 'Turn image into 3D model on Pic2Figure',
      contexts: ['image'],
    })
  })
})

chrome.contextMenus.onClicked.addListener((info) => {
  if (info.menuItemId === 'pic2figure-open-viewer') {
    openWorkspace()
  } else if (info.menuItemId === 'pic2figure-image-to-3d') {
    chrome.tabs.create({ url: IMAGE_TO_3D_URL })
  }
})

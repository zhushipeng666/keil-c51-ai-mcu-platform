let clients = []

function sendSSE(res, data) {
    res.write(`data: ${JSON.stringify(data)}\n\n`)
}

function addClient(res) {
    clients.push(res)
}

function removeClient(res) {
    clients = clients.filter(c => c !== res)
}

function broadcast(data) {
    clients = clients.filter(c => {
        try { sendSSE(c, data); return true }
        catch { return false }
    })
}

function getClientCount() {
    return clients.length
}

function broadcastToAll(data) {
    for (const c of [...clients]) {
        try { sendSSE(c, data) } catch { removeClient(c) }
    }
}

module.exports = {
    sendSSE,
    addClient,
    removeClient,
    broadcast,
    getClientCount,
    broadcastToAll,
}

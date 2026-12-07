export const bookList = (params) => http.get('/books/list', { params })
export const putOnShelve = (id) => http.get('/books/putOnShelve', { params: { id } })

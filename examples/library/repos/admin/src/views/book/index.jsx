import { Table, Button } from 'antd'
import { bookList, putOnShelve } from '../../api/book'

export default BookList
function BookList() {
  return (
    <>
      <Button type="primary">新增图书</Button>
      <Table columns={[
        { title: '书名', dataIndex: 'title' },
        { title: '操作', render: () => (<><a>编辑</a><a>上架 / 下架</a></>) },
      ]} />
    </>
  )
}

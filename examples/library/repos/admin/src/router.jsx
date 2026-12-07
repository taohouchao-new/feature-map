import React, { lazy } from 'react'

export const routes = [
  { path: '/books', meta: { title: '图书管理' }, children: [
    { path: '/books', meta: { title: '图书列表' }, component: lazy(() => import('./views/book')) },
    { path: '/books/edit', meta: { title: '编辑图书', hideInMenu: true }, component: lazy(() => import('./views/book/edit')) },
  ] },
  { path: '/loans', meta: { title: '借阅管理' }, children: [
    { path: '/loans', meta: { title: '借阅记录' }, component: lazy(() => import('./views/loan')) },
  ] },
]

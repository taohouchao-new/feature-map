<template>
  <view>
    <input placeholder="搜索书名、作者" />
    <view v-for="book in books">{{ book.title }}</view>
  </view>
</template>

@RestController
@RequestMapping("/books")
public class BookController {

    @GetMapping("/list")
    public R list(BookQuery query) { return R.ok(bookService.page(query)); }

    @GetMapping("/{id}")
    public R detail(Long id) { return R.ok(bookService.detail(id)); }

    @PostMapping("/add")
    public R add(@RequestBody Book book) { bookService.add(book); return R.ok(); }

    @PutMapping("/edit")
    public R edit(@RequestBody Book book) { bookService.edit(book); return R.ok(); }
}

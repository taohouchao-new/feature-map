@RestController
@RequestMapping("/loans")
public class LoanController {

    @PostMapping("/borrow")
    public R borrow(Long bookId) { return R.ok(loanService.borrow(bookId)); }

    @PostMapping("/approve")
    public R approve(Long loanId) { loanService.approve(loanId); return R.ok(); }

    @GetMapping("/mine")
    public R mine() { return R.ok(loanService.mine()); }
}

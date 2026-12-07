@RestController
@RequestMapping("/report")
public class ReportController {

    @GetMapping("/old")
    public R old() { return R.ok(reportService.old()); }
}

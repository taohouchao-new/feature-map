public class OverdueTask {

    @Async
    @Scheduled(cron = "0 0 9 * * ?")
    public void remindOverdue() { /* 每天 9 点给逾期未还的读者发订阅消息 */ }
}

<?php
declare(strict_types=1);

$config = require __DIR__ . '/config.php';

session_name($config['session_name']);
session_set_cookie_params([
    'httponly' => true,
    'samesite' => 'Strict',
    'secure'   => (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off'),
]);
session_start();

if (empty($_SESSION['csrf_token'])) {
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
}

function e(string $val): string {
    return htmlspecialchars($val, ENT_QUOTES, 'UTF-8');
}

function verify_csrf(): void {
    $token = $_POST['csrf_token'] ?? '';
    if (!hash_equals($_SESSION['csrf_token'] ?? '', $token)) {
        http_response_code(403);
        exit('طلب غير مصرح به (رمز التحقق غير صالح).');
    }
}

function atomic_write(string $path, string $content): bool {
    $tmp = $path . '.' . bin2hex(random_bytes(6)) . '.tmp';
    if (file_put_contents($tmp, $content, LOCK_EX) === false) {
        return false;
    }
    if (!rename($tmp, $path)) {
        @unlink($tmp);
        return false;
    }
    return true;
}

function load_portal_data(string $jsonPath): array {
    if (!is_file($jsonPath)) {
        return ['portal' => [], 'ambientTracks' => [], 'series' => []];
    }
    $raw = file_get_contents($jsonPath);
    $decoded = json_decode($raw ?: '{}', true);
    return is_array($decoded) ? $decoded : ['portal' => [], 'ambientTracks' => [], 'series' => []];
}

function save_portal_data(array $config, array $data): bool {
    $json = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);
    if ($json === false) {
        return false;
    }
    $js = "window.PORTAL_DATA = " . $json . ";\n";
    return atomic_write($config['data_json_path'], $json . "\n")
        && atomic_write($config['data_js_path'], $js);
}

$message = '';
$error = '';

// Logout
if (isset($_POST['action']) && $_POST['action'] === 'logout') {
    verify_csrf();
    $_SESSION = [];
    session_destroy();
    header('Location: index.php');
    exit;
}

// Login
if (isset($_POST['action']) && $_POST['action'] === 'login') {
    verify_csrf();
    $user = trim((string)($_POST['username'] ?? ''));
    $pass = (string)($_POST['password'] ?? '');
    if (hash_equals($config['admin_user'], $user) && password_verify($pass, $config['admin_password_hash'])) {
        session_regenerate_id(true);
        $_SESSION['authenticated'] = true;
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
        header('Location: index.php');
        exit;
    } else {
        $error = 'اسم المستخدم أو كلمة المرور غير صحيحة.';
    }
}

$isAuth = !empty($_SESSION['authenticated']);

// Handle save when authenticated
if ($isAuth && isset($_POST['action']) && $_POST['action'] === 'save_series') {
    verify_csrf();
    $data = load_portal_data($config['data_json_path']);
    $seriesId = (string)($_POST['series_id'] ?? '');
    $found = false;

    foreach ($data['series'] as &$s) {
        if ($s['id'] === $seriesId) {
            $s['title'] = trim((string)($_POST['title'] ?? $s['title']));
            $s['hook'] = trim((string)($_POST['hook'] ?? $s['hook']));
            $s['description'] = trim((string)($_POST['description'] ?? $s['description']));
            $s['longDescription'] = trim((string)($_POST['longDescription'] ?? $s['longDescription']));
            $s['totalDuration'] = trim((string)($_POST['totalDuration'] ?? $s['totalDuration']));

            if (!empty($_POST['ep_title']) && is_array($_POST['ep_title'])) {
                foreach ($s['episodes'] as $i => &$ep) {
                    if (isset($_POST['ep_title'][$i])) {
                        $ep['title'] = trim((string)$_POST['ep_title'][$i]);
                    }
                    if (isset($_POST['ep_duration'][$i])) {
                        $ep['duration'] = trim((string)$_POST['ep_duration'][$i]);
                    }
                    if (isset($_POST['ep_audio'][$i])) {
                        $ep['audio'] = trim((string)$_POST['ep_audio'][$i]);
                    }
                }
                unset($ep);
            }
            $found = true;
            break;
        }
    }
    unset($s);

    if ($found && save_portal_data($config, $data)) {
        $message = 'تم حفظ التعديلات وتحديث الملفين (data.json و js/data.js) بأمان.';
    } else {
        $error = 'تعذّر حفظ التعديلات. تحقّق من صلاحيات الكتابة للملفات.';
    }
}

$data = $isAuth ? load_portal_data($config['data_json_path']) : [];
$activeSeriesId = $_GET['series'] ?? ($data['series'][0]['id'] ?? '');
$activeSeries = null;
if ($isAuth) {
    foreach ($data['series'] as $s) {
        if ($s['id'] === $activeSeriesId) {
            $activeSeries = $s;
            break;
        }
    }
}
?>
<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="robots" content="noindex, nofollow" />
  <title>إدارة المكتبة الصوتية</title>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&family=Readex+Pro:wght@500;600&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0; font-family: "IBM Plex Sans Arabic", sans-serif;
      background: #11100d; color: #f2ece1; line-height: 1.6;
    }
    .wrap { max-width: 1040px; margin: 0 auto; padding: 32px 20px; }
    .card {
      background: #1a1814; border: 1px solid rgba(209,169,94,.24);
      border-radius: 16px; padding: 24px; margin-bottom: 20px;
    }
    h1, h2 { font-family: "Readex Pro", sans-serif; margin: 0 0 12px; color: #d1a95e; }
    label { display: block; font-size: .88rem; color: #c7bdb0; margin: 12px 0 4px; }
    input[type="text"], input[type="password"], textarea {
      width: 100%; padding: 10px 12px; border-radius: 10px;
      border: 1px solid rgba(209,169,94,.22); background: #12100d; color: #f2ece1;
      font-family: inherit; font-size: .92rem;
    }
    .btn {
      display: inline-block; border: 0; border-radius: 10px; padding: 10px 18px;
      background: #d1a95e; color: #120f0a; font-weight: 600; cursor: pointer;
      font-family: inherit; font-size: .9rem; text-decoration: none;
    }
    .btn-ghost {
      background: transparent; border: 1px solid rgba(209,169,94,.3); color: #f2ece1;
    }
    .alert { padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; font-size: .92rem; }
    .alert-ok { background: rgba(68,158,104,.16); border: 1px solid rgba(68,158,104,.4); color: #a7e4be; }
    .alert-err { background: rgba(201,79,79,.16); border: 1px solid rgba(201,79,79,.4); color: #f2b4b4; }
    .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 20px; }
    .tabs { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
    .tab { padding: 8px 14px; border-radius: 999px; border: 1px solid rgba(209,169,94,.22); color: #d6ccbd; text-decoration: none; font-size: .86rem; }
    .tab.active { background: #d1a95e; color: #120f0a; font-weight: 600; }
    .ep-grid { display: grid; grid-template-columns: 70px 1fr 110px 210px; gap: 10px; align-items: center; padding: 10px 0; border-bottom: 1px solid rgba(255,255,255,.06); }
    @media (max-width: 720px) { .ep-grid { grid-template-columns: 1fr; } }
    .login-box { max-width: 420px; margin: 90px auto; }
  </style>
</head>
<body>
  <div class="wrap">
    <?php if (!$isAuth): ?>
      <div class="card login-box">
        <h1>دخول الإدارة</h1>
        <p style="color:#a79d8f;font-size:.9rem;margin:0 0 14px;">أدخل بيانات المسؤول لإدارة عناوين السلاسل والحلقات.</p>
        <?php if ($error): ?><div class="alert alert-err"><?= e($error) ?></div><?php endif; ?>
        <form method="post">
          <input type="hidden" name="action" value="login" />
          <input type="hidden" name="csrf_token" value="<?= e($_SESSION['csrf_token']) ?>" />
          <label for="username">اسم المستخدم</label>
          <input id="username" name="username" type="text" required autocomplete="username" />
          <label for="password">كلمة المرور</label>
          <input id="password" name="password" type="password" required autocomplete="current-password" />
          <div style="margin-top:18px;display:flex;gap:10px;">
            <button type="submit" class="btn">تسجيل الدخول</button>
            <a href="../index.html" class="btn btn-ghost">العودة للبوابة</a>
          </div>
        </form>
      </div>
    <?php else: ?>
      <div class="top">
        <div>
          <h1>لوحة إدارة المكتبة الصوتية</h1>
          <span style="color:#a79d8f;font-size:.86rem;">تُحفظ التعديلات تلقائيًا وبأمان في data.json و js/data.js</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <a href="../index.html" class="btn btn-ghost">عرض البوابة</a>
          <form method="post" style="margin:0;">
            <input type="hidden" name="action" value="logout" />
            <input type="hidden" name="csrf_token" value="<?= e($_SESSION['csrf_token']) ?>" />
            <button type="submit" class="btn btn-ghost">تسجيل الخروج</button>
          </form>
        </div>
      </div>

      <?php if ($message): ?><div class="alert alert-ok"><?= e($message) ?></div><?php endif; ?>
      <?php if ($error): ?><div class="alert alert-err"><?= e($error) ?></div><?php endif; ?>

      <div class="tabs">
        <?php foreach ($data['series'] as $s): ?>
          <a class="tab <?= $s['id'] === $activeSeriesId ? 'active' : '' ?>" href="?series=<?= e($s['id']) ?>">
            <?= e($s['shortTitle']) ?>
          </a>
        <?php endforeach; ?>
      </div>

      <?php if ($activeSeries): ?>
        <form method="post" class="card">
          <input type="hidden" name="action" value="save_series" />
          <input type="hidden" name="csrf_token" value="<?= e($_SESSION['csrf_token']) ?>" />
          <input type="hidden" name="series_id" value="<?= e($activeSeries['id']) ?>" />

          <h2>تعديل بيانات: <?= e($activeSeries['shortTitle']) ?></h2>

          <label>العنوان الكامل</label>
          <input type="text" name="title" value="<?= e($activeSeries['title']) ?>" required />

          <label>العبارة التشويقية</label>
          <input type="text" name="hook" value="<?= e($activeSeries['hook']) ?>" required />

          <label>الوصف المختصر (للبطاقة الرئيسية)</label>
          <textarea name="description" rows="2" required><?= e($activeSeries['description']) ?></textarea>

          <label>الوصف التفصيلي (لصفحة السلسلة)</label>
          <textarea name="longDescription" rows="3" required><?= e($activeSeries['longDescription']) ?></textarea>

          <label>إجمالي المدة</label>
          <input type="text" name="totalDuration" value="<?= e($activeSeries['totalDuration']) ?>" />

          <h2 style="margin-top:26px;">الحلقات (<?= count($activeSeries['episodes']) ?>)</h2>
          <?php foreach ($activeSeries['episodes'] as $i => $ep): ?>
            <div class="ep-grid">
              <strong style="color:#d1a95e;font-size:.86rem;"><?= e($ep['label']) ?></strong>
              <input type="text" name="ep_title[<?= $i ?>]" value="<?= e($ep['title']) ?>" aria-label="عنوان الحلقة" />
              <input type="text" name="ep_duration[<?= $i ?>]" value="<?= e($ep['duration']) ?>" placeholder="MM:SS" aria-label="المدة" />
              <input type="text" name="ep_audio[<?= $i ?>]" value="<?= e($ep['audio']) ?>" dir="ltr" aria-label="مسار الملف الصوتي" />
            </div>
          <?php endforeach; ?>

          <div style="margin-top:22px;">
            <button type="submit" class="btn">حفظ جميع التعديلات</button>
          </div>
        </form>
      <?php endif; ?>
    <?php endif; ?>
  </div>
</body>
</html>

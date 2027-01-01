<?php
// Ejemplo de uso del SDK de CraftAuth para PHP.
require_once __DIR__ . '/CraftAuth.php';

use CraftAuth\CraftAuth;
use CraftAuth\CraftAuthException;

$auth = new CraftAuth('pk_live_TU_CLAVE_PUBLICA');

try {
    echo 'API: ' . $auth->ping()['project']['name'] . PHP_EOL;

    // Usuario final (desde tu backend o app).
    $session = $auth->login('ana@correo.com', 'Password123');
    echo 'Sesión: ' . $session['user']['username'] . PHP_EOL;

    // Licencia en un dispositivo.
    $result = $auth->activateLicense('CA-XXXX-XXXX-XXXX-XXXX', 'mi-equipo', 'Windows');
    echo 'Licencia válida: ' . ($result['valid'] ? 'sí' : 'no') . PHP_EOL;

    // Operaciones de servidor (solo desde tu backend, con la clave secreta).
    // $server = new CraftAuth('sk_live_TU_CLAVE_SECRETA');
    // $created = $server->createLicenses([
    //     'plan' => 'pro',
    //     'category' => 'subscription',
    //     'max_activations' => 3,
    //     'count' => 5,
    //     'note' => 'Pedido 1042',
    // ]);
    // echo 'Licencias creadas: ' . count($created['licenses']) . PHP_EOL;
} catch (CraftAuthException $error) {
    echo 'Error (' . $error->errorCode . '): ' . $error->getMessage() . PHP_EOL;
}

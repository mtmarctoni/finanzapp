import { db, sql } from '@vercel/postgres';

import { requireLocalDatabase } from '../lib/db-local';

import { fillEveryTable } from './db/every-table';

requireLocalDatabase();

// Test user details
const TEST_USER_UUID = 'f7a8b9c0-1e2f-3d45-6a7b-1234567890cd';

async function resetTestUserData() {
  try {
    // An entry and an API key belong to a user in the table `users`.
    await sql`
      INSERT INTO users (id, name, email)
      VALUES (${TEST_USER_UUID}, 'Test User', 'test@example.com')
      ON CONFLICT (id) DO NOTHING
    `;

    console.log('Deleting finance_entries for test user...');
    await sql`DELETE FROM finance_entries WHERE user_id = ${TEST_USER_UUID}`;
    await sql`DELETE FROM entry_changes WHERE user_id = ${TEST_USER_UUID}`;
    console.log('Deleting safebox_movements for test user...');
    await sql`DELETE FROM safebox_movements WHERE user_id = ${TEST_USER_UUID}`;
    // Insert random finance_entries for the test user
    const categories = [
      { tipo: 'Salario', accion: 'Ingreso' },
      { tipo: 'Vivienda', accion: 'Inversión' },
      { tipo: 'Ocio', accion: 'Gasto' },
      { tipo: 'Comida', accion: 'Gasto' },
      { tipo: 'Transporte', accion: 'Gasto' },
      { tipo: 'Ahorro', accion: 'Ingreso' },
      { tipo: 'Servicios', accion: 'Gasto' },
      { tipo: 'Salud', accion: 'Gasto' },
      { tipo: 'Negocio', accion: 'Inversión' },
    ];
    const randomDetails = [
      'Pago mensual',
      'Compra supermercado',
      'Cena restaurante',
      'Suscripción online',
      'Recibo luz',
      'Recibo agua',
      'Transferencia',
      'Ingreso extra',
      'Taxi',
      'Gasolina',
    ];
    const today = new Date();

    // Deterministic monthly Vivienda entries so the e2e analytics spec can
    // rely on more than one page (10 rows) of Vivienda movements.
    const viviendaEntries = Array.from({ length: 12 }).map((_, i) => {
      const date = new Date(today);
      date.setMonth(today.getMonth() - i);
      date.setDate(5);
      return {
        id: crypto.randomUUID(),
        que: 'Alquiler',
        accion: 'Gasto',
        tipo: 'Vivienda',
        plataforma_pago: 'Domiciliación',
        detalle1: 'Piso centro',
        detalle2: 'Alquiler mensual',
        cantidad: 800.0,
        fecha: date.toISOString().slice(0, 10),
        user_id: TEST_USER_UUID,
      };
    });

    const randomFinanceEntries = Array.from({ length: 15 }).map(() => {
      const cat = categories[Math.floor(Math.random() * categories.length)];
      const amount = parseFloat(
        (
          Math.random() * (cat.accion === 'Ingreso' ? 2000 : 300) +
          (cat.accion === 'Ingreso' ? 500 : 10)
        ).toFixed(2),
      );
      const daysAgo = Math.floor(Math.random() * 60);
      const date = new Date(today);
      const plataforma_pago = [
        'Transferencia',
        'Tarjeta',
        'Efectivo',
        'Domiciliación',
      ][Math.floor(Math.random() * 4)];
      date.setDate(today.getDate() - daysAgo);
      return {
        id: crypto.randomUUID(),
        que:
          cat.accion === 'Ingreso'
            ? 'Ingreso aleatorio'
            : cat.accion === 'Gasto'
              ? 'Gasto aleatorio'
              : 'Inversión aleatoria',
        accion: cat.accion,
        tipo: cat.tipo,
        plataforma_pago: plataforma_pago,
        detalle1:
          randomDetails[Math.floor(Math.random() * randomDetails.length)],
        detalle2:
          randomDetails[Math.floor(Math.random() * randomDetails.length)],
        cantidad: amount,
        fecha: date.toISOString().slice(0, 10),
        user_id: TEST_USER_UUID,
      };
    });

    for (const entry of [...randomFinanceEntries, ...viviendaEntries]) {
      await sql`
                INSERT INTO finance_entries (
                    id, que, accion, tipo, plataforma_pago, detalle1, detalle2, cantidad, fecha, user_id
                ) VALUES (
                    ${entry.id}, ${entry.que}, ${entry.accion}, ${entry.tipo}, ${entry.plataforma_pago},
                    ${entry.detalle1}, ${entry.detalle2}, ${entry.cantidad}, ${entry.fecha}, ${entry.user_id}
                )
                ON CONFLICT (id) DO NOTHING;
            `;
    }
    console.log(
      `Inserted ${randomFinanceEntries.length + viviendaEntries.length} finance_entries for test user.`,
    );

    console.log('Deleting recurring_records for test user...');
    await sql`DELETE FROM recurring_records WHERE user_id = ${TEST_USER_UUID}`;

    // Add more tables here if needed, e.g. users, etc.
    // await sql`DELETE FROM users WHERE id = ${TEST_USER_ID} OR id = ${TEST_USER_UUID}`;

    // Insert some recurring records for the test user
    const recurringRecords = [
      {
        id: crypto.randomUUID(),
        name: 'Nómina',
        accion: 'Ingreso',
        tipo: 'Salario',
        detalle1: 'Empresa S.A.',
        detalle2: 'Nómina mensual',
        amount: 2500.0,
        every_n: 1,
        unit: 'month',
        first_dates: '{2027-01-01}',
        active: true,
        plataforma_pago: 'Transferencia',
        user_id: TEST_USER_UUID,
      },
      {
        id: crypto.randomUUID(),
        name: 'Alquiler',
        accion: 'Gasto',
        tipo: 'Vivienda',
        detalle1: 'Piso centro',
        detalle2: 'Alquiler mensual',
        amount: 800.0,
        every_n: 1,
        unit: 'month',
        first_dates: '{2027-01-05}',
        active: true,
        plataforma_pago: 'Domiciliación',
        user_id: TEST_USER_UUID,
      },
      {
        id: crypto.randomUUID(),
        name: 'Gimnasio',
        accion: 'Gasto',
        tipo: 'Ocio',
        detalle1: 'Gimnasio Premium',
        detalle2: 'Cuota mensual',
        amount: 45.9,
        every_n: 1,
        unit: 'month',
        first_dates: '{2027-01-10}',
        active: true,
        plataforma_pago: 'Tarjeta',
        user_id: TEST_USER_UUID,
      },
    ];

    for (const record of recurringRecords) {
      await sql`
                INSERT INTO recurring_records (
                    id, name, accion, tipo, detalle1, detalle2, amount, 
                    every_n, unit, first_dates, active, plataforma_pago, user_id
                )
                VALUES (
                    ${record.id}, ${record.name}, ${record.accion}, ${record.tipo}, 
                    ${record.detalle1}, ${record.detalle2}, ${record.amount}, 
                    ${record.every_n}, ${record.unit}, ${record.first_dates}, ${record.active},
                    ${record.plataforma_pago}, ${record.user_id}
                )
                ON CONFLICT (id) DO NOTHING;
            `;
    }
    console.log(
      `Inserted ${recurringRecords.length} recurring records for test user.`,
    );
    // Populate the canonical `categories` table. Both seed paths above write via
    // raw SQL, which bypasses the app's provisionCategory() hook, so without this
    // the "categoria" dropdown would start empty in dev and CI.
    console.log('Syncing categories for test user...');
    await sql`
      INSERT INTO categories (user_id, name)
      SELECT DISTINCT user_id, TRIM(tipo)
        FROM finance_entries
       WHERE user_id = ${TEST_USER_UUID}
         AND tipo IS NOT NULL AND TRIM(tipo) <> ''
      UNION
      SELECT DISTINCT user_id, TRIM(tipo)
        FROM recurring_records
       WHERE user_id = ${TEST_USER_UUID}
         AND tipo IS NOT NULL AND TRIM(tipo) <> ''
      ON CONFLICT (user_id, name) DO NOTHING
    `;

    const client = await db.connect();
    await fillEveryTable(client);

    console.log('Test user data reset complete.');
  } catch (error) {
    console.error('Error resetting test user data:', error);
    process.exit(1);
  } finally {
    process.exit(0);
  }
}

void resetTestUserData();

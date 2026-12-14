const { PGlite } = require('@electric-sql/pglite')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const sql = name => fs.readFileSync('supabase/migrations/'+name+'.sql', 'utf8')

async function run() {
  const db = new PGlite()
  const school = '10000000-0000-0000-0000-000000000001'
  const user = '10000000-0000-0000-0000-000000000002'
  const other = '10000000-0000-0000-0000-000000000003'
  await db.exec(`
    create table users (id uuid primary key, school_id uuid);
    create table schools (id uuid primary key, director_user_id uuid, vice_director_user_id uuid,
      acting_director_user_id uuid, academic_head_user_id uuid, measurement_head_user_id uuid);
    insert into schools(id) values ('${school}');
    insert into users values ('${user}','${school}'), ('${other}','${other}');
  `)
  const functions = ['restore_school_backup', 'backup_restore_prepare']
  for(const [index,file] of ['109_school_backup_restore','110_school_backup_batches'].entries()){
    const source = sql(file).split('create or replace function public.'+functions[index]+'(')[1]
    await db.exec('create or replace function public.'+functions[index]+'('+source.slice(0,source.indexOf('$$;')+3))
  }
  const migration = sql('119_academic_band_leads')
  await db.exec(migration)
  await db.exec(migration)
  for (const name of functions) {
    const {rows:[{prosrc}]} = await db.query('select prosrc from pg_proc where proname = $1',[name])
    // Execute the updated assignments and tenant checks without unrelated school data.
    const snippet = prosrc.slice(prosrc.indexOf('measurement_head_user_id = (p_payload'))
    const body = snippet.slice(0,snippet.indexOf('end if;')+7)
    await db.exec(`create or replace function test_restore(p_school_id uuid,p_payload jsonb)
      returns void language plpgsql as $$ begin update schools s set ${body} end $$;`)
    const restore = patch => db.query('select test_restore($1,$2)', [school,JSON.stringify({data:{school:patch}})])
    const assigned = async () => (await db.query('select academic_primary_lower_id from schools')).rows[0].academic_primary_lower_id
    await restore({academic_primary_lower_id:user})
    await restore({})
    assert.equal(await assigned(),user)
    await assert.rejects(restore({academic_primary_lower_id:other}),/บุคลากรของโรงเรียน/)
    assert.equal(await assigned(),user)
    await restore({academic_primary_lower_id:null})
    assert.equal(await assigned(),null)
  }
  await db.close()
  console.log('PASS: migration 119 twice, both restore functions, old backups, clear and foreign-school rollback')
}
run().catch(error=>{console.error(error.message);process.exitCode=1})

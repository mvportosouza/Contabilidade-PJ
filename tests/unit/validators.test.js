import { describe, expect, it } from 'vitest'
import { BACKUP_VERSION, formatCnpj, isValidCnpj, isValidCpf, normalizeBackup, normalizeCnpj, normalizeDateOnly, normalizeEmpresa, normalizeMonthKey, normalizeSocio, validateBackup } from '../../lib/validators'

describe('validação e backup',()=>{
 it('normaliza datas sem deslocamento',()=>{ expect(normalizeDateOnly('2026-08-18')).toBe('2026-08-18'); expect(normalizeDateOnly('2026-02-30')).toBeNull(); expect(normalizeDateOnly('2026-8-18')).toBeNull() })
 it('valida competência YYYY-MM',()=>{ expect(normalizeMonthKey('2026-08')).toBe('2026-08'); expect(normalizeMonthKey('2026-13')).toBeNull(); expect(normalizeMonthKey('08-2026')).toBeNull() })
 it('valida CNPJ numérico e alfanumérico e formata os 14 caracteres',()=>{
   expect(isValidCnpj('11.222.333/0001-81')).toBe(true);
   expect(normalizeCnpj('12.abc.345/01de-35')).toBe('12ABC34501DE35');
   expect(isValidCnpj('12.ABC.345/01DE-35')).toBe(true);
   expect(formatCnpj('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
   expect(isValidCnpj('12.ABC.345/01DE-36')).toBe(false);
   expect(isValidCnpj('AAAAAAAAAAAAAA')).toBe(false);
 });
 it('normaliza os dados cadastrais da empresa e valida CNPJ e data',()=>{
   expect(normalizeEmpresa({cnpj:'12.ABC.345/01DE-35',razaoSocial:'  Empresa   Exemplo LTDA  ',dataAbertura:'2020-03-15'})).toEqual({
     cnpj:'12ABC34501DE35',inscricaoMunicipal:'',razaoSocial:'Empresa Exemplo LTDA',dataAbertura:'2020-03-15',
     endereco:'',cep:'',email:'',telefone:'',regimeTributario:'simples_puro'
   });
   expect(normalizeEmpresa({regimeTributario:'simples_hibrido'}).regimeTributario).toBe('simples_hibrido');
   expect(()=>normalizeEmpresa({regimeTributario:'lucro_real'})).toThrow(/Modalidade de tributação inválida/i);
   expect(()=>normalizeEmpresa({cnpj:'12ABC34501DE36'})).toThrow(/CNPJ.*inválido/i);
   expect(()=>normalizeEmpresa({dataAbertura:'2026-02-30'})).toThrow(/Data de Abertura inválida/i);
 });
 it('normaliza backup legado',()=>{ const b=normalizeBackup({version:3,transactions:[{id:'old',tipo:'receita',valor:1000,data:'2026-08-18',nome:'Cliente'}],favorites:[],proLaboreMap:{'2026-08':2000},contabMap:{},irrfMap:{}}); expect(b.version).toBe(BACKUP_VERSION); expect(b.schema).toBe('contabilidade-pj-backup'); expect(b.txs[0].id).toBe('old'); expect(b.plMap['2026-08']).toBe(2000) })
 it('padroniza despesas Conta e preserva o restante do lançamento e dos favoritos',()=>{
   const b=normalizeBackup({
     version:BACKUP_VERSION,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-12-26T12:00:00.000Z',
     txs:[
       {id:'conta-1',tipo:'despesa',valor:168.50,data:'2026-12-15',nome:'Conta',categoria:'Conta',descricao:'Cesta conta Bradesco'},
       {id:'conta-2',tipo:'despesa',valor:195,data:'2026-12-15',nome:'Conta',categoria:' conta '},
       {id:'receita-conta',tipo:'receita',valor:250,data:'2026-12-16',nome:'Conta',categoria:'Conta'},
     ],
     favs:[
       {id:'fav-conta',tipo:'despesa',nome:'Conta',categoria:'Conta'},
       {id:'fav-bank',tipo:'despesa',nome:'Conta Bancária',categoria:'Conta Bancária'},
     ],
   });

   expect(b.txs.slice(0,2).map(tx=>({nome:tx.nome,categoria:tx.categoria}))).toEqual([
     {nome:'Conta Bancária',categoria:'Conta Bancária'},
     {nome:'Conta Bancária',categoria:'Conta Bancária'},
   ]);
   expect(b.txs[0]).toMatchObject({valor:168.50,data:'2026-12-15',descricao:'Cesta conta Bradesco'});
   expect(b.txs[2]).toMatchObject({nome:'Conta',categoria:'Conta'});
   expect(b.favs.map(fav=>({nome:fav.nome,categoria:fav.categoria}))).toEqual([
     {nome:'Conta Bancária',categoria:'Conta Bancária'},
     {nome:'Conta Bancária',categoria:'Conta Bancária'},
   ]);
 });

 it('valida e normaliza o cadastro de sócios por nome completo e CPF',()=>{
   expect(isValidCpf('529.982.247-25')).toBe(true);
   expect(isValidCpf('111.111.111-11')).toBe(false);
   const socio=normalizeSocio({id:'socio-1',nome:'Maria de Souza',cpf:'529.982.247-25'});
   expect(socio).toEqual({id:'socio-1',nome:'Maria de Souza',cpf:'52998224725'});
   expect(()=>normalizeSocio({id:'socio-2',nome:'Maria',cpf:'52998224725'})).toThrow(/nome completo/i);
 });
 it('inclui sócios no backup e mantém compatibilidade com backups antigos',()=>{
   const current=normalizeBackup({
     version:BACKUP_VERSION,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-12-22T12:00:00.000Z',
     txs:[],
     favs:[],
     socios:[{id:'socio-1',nome:'Maria de Souza',cpf:'52998224725'}],
     empresa:{cnpj:'12ABC34501DE35',razaoSocial:'Empresa Exemplo LTDA'},
   });
   expect(current.socios).toEqual([{id:'socio-1',nome:'Maria de Souza',cpf:'52998224725'}]);
   expect(current.empresa.cnpj).toBe('12ABC34501DE35');
   expect(current.empresa.razaoSocial).toBe('Empresa Exemplo LTDA');
   const legacy=normalizeBackup({version:8,transactions:[],favorites:[]});
   expect(legacy.socios).toEqual([]);
   expect(legacy.empresa).toEqual(normalizeEmpresa({}));
   expect(()=>normalizeBackup({
     version:BACKUP_VERSION,schema:'contabilidade-pj-backup',exportedAt:'2026-12-22T12:00:00.000Z',
     txs:[],favs:[],socios:[
       {id:'socio-1',nome:'Maria de Souza',cpf:'52998224725'},
       {id:'socio-2',nome:'Joana da Silva',cpf:'52998224725'},
     ],
   })).toThrow(/CPF já cadastrado/i);
 });

 it('rejeita valor inválido',()=>{ expect(()=>validateBackup({version:4,schema:'contabilidade-pj-backup',exportedAt:'2026-08-30T13:00:00.000Z',txs:[{id:'bad',tipo:'receita',valor:-1,data:'2026-08-18'}],favs:[]})).toThrow(/valor inválido/i) })
 it('rejeita versão futura',()=>{ expect(()=>validateBackup({version:BACKUP_VERSION+1,schema:'contabilidade-pj-backup',exportedAt:'2026-08-30T13:00:00.000Z',txs:[],favs:[]})).toThrow(/versão mais nova/i) })
 it('resolve IDs duplicados',()=>{ const b=normalizeBackup({version:4,schema:'contabilidade-pj-backup',exportedAt:'2026-08-30T13:00:00.000Z',txs:[{id:'same',tipo:'receita',valor:100,data:'2026-08-01'},{id:'same',tipo:'receita',valor:200,data:'2026-08-02'}],favs:[]}); expect(b.txs[0].id).toBe('same'); expect(b.txs[1].id).not.toBe('same') })

 it('preserva todos os campos fiscais ao normalizar e restaurar um backup',()=>{
   const fiscal={
     recebido:false,
     cnae:'8630-5/04',
     codigoServico:'04.12.01',
     nbs:'1.2301.23.00',
     indOp:'030102',
     descontoAtivo:true,
     descontoTipo:'percentual',
     descontoValor:'10,00',
     issMunicipal:true,
     municipioPrestacao:'Aracaju/SE',
     descricaoServico:'Prestação de serviço odontológico (8630-5/04) nos dias: 13/11/2026',
     notaGerada:true,
     numeroNota:'NF-2026-001',
     dataEmissao:'2026-11-14',
     taxaISS:'2,00',
     informadoContab:true,
   };
   const backup=normalizeBackup({
     version:BACKUP_VERSION,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-11-19T12:00:00.000Z',
     txs:[{id:'fiscal-1',tipo:'receita',valor:220,data:'2026-11-13',...fiscal}],
     favs:[],
   });
   expect(Object.fromEntries(Object.keys(fiscal).map(key=>[key,backup.txs[0][key]]))).toEqual(fiscal);
 });

 it('preserva o município da prestação e aplica Aracaju/SE em registros legados',()=>{
   const withCity=normalizeBackup({
     version:BACKUP_VERSION,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-11-21T12:00:00.000Z',
     txs:[{id:'city-1',tipo:'receita',valor:220,data:'2026-11-13',municipioPrestacao:'Nossa Senhora do Socorro/SE'}],
     favs:[],
   });
   expect(withCity.txs[0].municipioPrestacao).toBe('Nossa Senhora do Socorro/SE');
   const legacy=normalizeBackup({version:3,transactions:[{id:'city-legacy',tipo:'receita',valor:220,data:'2026-10-13'}],favorites:[]});
   expect(legacy.txs[0].municipioPrestacao).toBe('Aracaju/SE');
 });

 it('mantém compatibilidade com lançamentos antigos sem o campo recebido',()=>{
   const backup=normalizeBackup({
     version:3,
     transactions:[{id:'legacy-receita',tipo:'receita',valor:220,data:'2026-10-13'}],
     favorites:[],
   });
   // Antes da existência do campo, a interface tratava ausência como recebido.
   expect(backup.txs[0].recebido).toBe(true);
   expect(backup.txs[0].cnae).toBe('');
   expect(backup.txs[0].issMunicipal).toBe(false);
 });

 it('rejeita tipos inválidos nos novos campos fiscais',()=>{
   const base={id:'fiscal-invalid',tipo:'receita',valor:220,data:'2026-11-13'};
   const backup={version:BACKUP_VERSION,schema:'contabilidade-pj-backup',exportedAt:'2026-11-19T12:00:00.000Z',txs:[base],favs:[]};
   expect(()=>normalizeBackup({...backup,txs:[{...base,recebido:'false'}]})).toThrow(/recebido.*tipo inválido/i);
   expect(()=>normalizeBackup({...backup,txs:[{...base,issMunicipal:'true'}]})).toThrow(/issMunicipal.*tipo inválido/i);
   expect(()=>normalizeBackup({...backup,txs:[{...base,cnae:86305}]})).toThrow(/cnae.*tipo inválido/i);
 });
})

 describe('backup de DAS pago e CPP automática',()=>{
 it('aceita mês de caixa sem inventar o dia do pagamento e mantém compatibilidade com date antigo',()=>{
   const b=normalizeBackup({
     version:7,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-12-16T12:00:00.000Z',
     txs:[],
     favs:[],
     dasPaidMap:{
       '2026-09':{principalPaidAmount:1500.02,paid:true,status:'paid',paymentMonth:'2026-10',cppPartilha:0.434},
       '2026-10':{principalPaidAmount:2012.19,paid:true,status:'paid',paymentDate:'2026-11-20',cppPartilha:0.434}
     }
   });
   expect(b.dasPaidMap['2026-09'].paymentMonth).toBe('2026-10');
   expect(b.dasPaidMap['2026-09'].paymentDate).toBe('');
   expect(b.dasPaidMap['2026-10'].paymentMonth).toBe('2026-11');
 });
 it('rejeita mês de pagamento inválido',()=>{
   expect(()=>normalizeBackup({
     version:7,schema:'contabilidade-pj-backup',exportedAt:'2026-12-16T12:00:00.000Z',txs:[],favs:[],
     dasPaidMap:{'2026-10':{principalPaidAmount:2012.19,paid:true,status:'paid',paymentMonth:'2026-13',cppPartilha:0.434}}
   })).toThrow(/mês de pagamento inválido/i);
 });

 it('preserva dados de DAS pago e fração da CPP em backups atuais',()=>{
   const b=normalizeBackup({
     version:6,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-12-16T12:00:00.000Z',
     txs:[],
     favs:[],
     dasPaidMap:{'2026-10':{
       principalPaidAmount:2012.19,
       paid:true,
       status:'paid',
       paymentDate:'2026-11-20',
       cppPartilha:0.434,
       anexo:'III',
       faixa:2
     }}
   });
   expect(b.dasPaidMap['2026-10']).toMatchObject({
     principalPaidAmount:2012.19,
     paid:true,
     status:'paid',
     paymentDate:'2026-11-20',
     cppPartilha:0.434,
     anexo:'III',
     faixa:2
   });
 });
 it('não considera DAS pendente como CPP paga no backup',()=>{
   const b=normalizeBackup({
     version:5,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-12-16T12:00:00.000Z',
     txs:[],
     favs:[],
     dasPaidMap:{'2026-11':{
       principalPaidAmount:2012.19,
       paid:false,
       status:'pending',
       paymentDate:'',
       cppPartilha:0.434
     }}
   });
   expect(b.dasPaidMap['2026-11'].paid).toBe(false);
 });
 it('ignora metadados de conciliação DARF legados de backups v10',()=>{
   const backup=normalizeBackup({
     version:10,
     schema:'contabilidade-pj-backup',
     exportedAt:'2026-12-24T13:00:00.000Z',
     txs:[],
     favs:[],
     darfReconciliationMap:{'2026-11':{guideInssAmount:593.47,guideIrrfAmount:147.68}},
   });
   expect(backup.version).toBe(12);
   expect(backup).not.toHaveProperty('darfReconciliationMap');
 });
});

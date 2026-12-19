'use strict';
module.exports = {
 async up(q,S) {
   await q.createTable('contractor_work_orders',{
     id:{type:S.INTEGER,primaryKey:true,autoIncrement:true,allowNull:false},
     workOrderId:{type:S.INTEGER,allowNull:false,references:{model:'work_orders',key:'id'},onDelete:'RESTRICT',onUpdate:'CASCADE'},
     contractorId:{type:S.INTEGER,allowNull:false,references:{model:'contractors',key:'id'},onDelete:'RESTRICT',onUpdate:'CASCADE'},
     status:{type:S.ENUM('DRAFT','SUBMITTED','ISSUED','CANCELLED'),allowNull:false,defaultValue:'DRAFT'},
     details:{type:S.JSON,allowNull:false},createdBy:{type:S.INTEGER,allowNull:true},updatedBy:{type:S.INTEGER,allowNull:true},
     createdAt:{type:S.DATE,allowNull:false},updatedAt:{type:S.DATE,allowNull:false},
   });
   await q.addIndex('contractor_work_orders',['workOrderId','status']);
   await q.addIndex('contractor_work_orders',['contractorId']);
 },
 async down(q){await q.dropTable('contractor_work_orders');}
};

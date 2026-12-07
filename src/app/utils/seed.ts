import bcrypt from "bcryptjs";
import { Role } from "../../../generated/prisma/enums"
import { prisma } from "../lib/prisma"
import config from "../config";


export const seedSuperAdmin = async () => {
	try {
        const isSuperAdminExist = await prisma.user.findFirst({
		    where: { 
                role: Role.SUPER_ADMIN
            },
	    });

	    if(isSuperAdminExist) {
		    console.log("Super Admin already exists.");
		    return;
	    }

	    const name = config.super_admin_name;
	    const email = config.super_admin_email;
	    const password = config.super_admin_password;

	    if(!name || !email || !password) {
		    throw new Error("Super Admin Name, Email and Password are missing!");
	    }

	    const hashPassword = await bcrypt.hash(
		    password,
		    Number(config.bcrypt_salt_rounds) || 10,
	    );

	    const superAdmin = await prisma.user.create({
		    data: {
			    name,
			    email,
			    password: hashPassword,
			    role: Role.SUPER_ADMIN,
                needPasswordChange: false,
                emailVerified: true
		    },
	    });

        console.log("Super Admin is Created. ", superAdmin);

    } catch (error) {
        console.log("Error Seeding Super Admin: ", error);

        await prisma.user.delete({
            where: {
                email: config.super_admin_email
            }
        })
    }
};

export const seedTesterAdmin = async () => {
    try {
        const isTesterAdminExist = await prisma.user.findUnique({
		    where: { 
                email: config.tester_admin_email
            },
	    });

	    if(isTesterAdminExist) {
		    console.log("Tester Admin is already exists.");
		    return;
	    }

	    const name = config.tester_admin_name;
	    const email = config.tester_admin_email;
	    const password = config.tester_admin_password;

	    if(!name || !email || !password) {
		    throw new Error("Tester Admin Name, Email and Password are missing!");
	    }

	    const hashPassword = await bcrypt.hash(
		    password,
		    Number(config.bcrypt_salt_rounds) || 10,
	    );

	    const testerAdmin = await prisma.user.create({
		    data: {
			    name,
			    email,
			    password: hashPassword,
			    role: Role.ADMIN,
                needPasswordChange: false,
                emailVerified: true
		    },
	    });

        console.log("Tester Admin is Created. ", testerAdmin);

    } catch (error) {
        console.log("Error Seeding Tester Admin: ", error);

        await prisma.user.delete({
            where: {
                email: config.tester_admin_email
            }
        })
    }
}

export const seedTesterDoctor = async () => {
    try {
        const isTesterDoctorExist = await prisma.user.findUnique({
		    where: { 
                email: config.tester_doctor_email
            },
	    });

	    if(isTesterDoctorExist) {
		    console.log("Tester Doctor is already exists.");
		    return;
	    }

	    const name = config.tester_doctor_name;
	    const email = config.tester_doctor_email;
	    const password = config.tester_doctor_password;

	    if(!name || !email || !password) {
		    throw new Error("Tester Doctor Name, Email and Password are missing!");
	    }

	    const hashPassword = await bcrypt.hash(
		    password,
		    Number(config.bcrypt_salt_rounds) || 10,
	    );

	    const testerDoctor = await prisma.user.create({
		    data: {
			    name,
			    email,
			    password: hashPassword,
			    role: Role.DOCTOR,
                needPasswordChange: false,
                emailVerified: true
		    },
	    });

        console.log("Tester Doctor is Created. ", testerDoctor);

    } catch (error) {
        console.log("Error Seeding Tester Doctor: ", error);

        await prisma.user.delete({
            where: {
                email: config.tester_doctor_email
            }
        })
    }
}
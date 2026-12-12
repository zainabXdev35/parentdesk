import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDB() {
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
  console.log('✅ Connected to MongoDB');
}

// export async function connectDB() {
//   mongoose.set('strictQuery', true);

//   console.log('Mongo URI exists:', !!env.mongoUri);
//   console.log('Mongo URI:', env.mongoUri?.substring(0, 15));

//   await mongoose.connect(env.mongoUri, {
//     serverSelectionTimeoutMS: 10000
//   });

//   console.log('Connected to MongoDB');
// }